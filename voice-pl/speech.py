"""PL offline recognizer. Use the Vosk C API directly, no pip on the MGU."""
import ctypes as c
import json
import os
import wave
import array
import hashlib
import zipfile
import sys
import shutil
from pathlib import Path
ROOT=Path('/var/opt/bimmer-voice-pl/state')
MODEL=ROOT/'pl-022'

def install():
    stage=ROOT/'staging'
    if stage.exists():
        shutil.rmtree(stage)
    stage.mkdir(mode=0o700)
    for name,prefix,expected in [
        ('lib','vosk/','25e025093c4399d7278f543568ed8cc5460ac3a4bf48c23673ace1e25d26619f'),
        ('pl','vosk-model-small-pl-0.22/','c4cd16498ea544f446f9e9a55cbd602b71cfe5a2b6f2b0834d81e1b6fce15f0d')]:
        src=ROOT/(name+'.zip')
        h=hashlib.sha256()
        with src.open('rb') as f:
            for chunk in iter(lambda:f.read(65536),b''):
                h.update(chunk)
        if h.hexdigest()!=expected:
            src.unlink()
            raise ValueError('checksum')
        with zipfile.ZipFile(src) as z:
            for entry in z.infolist():
                if entry.is_dir() or not entry.filename.startswith(prefix):continue
                rel=Path(entry.filename[len(prefix):])
                if rel.is_absolute() or '..' in rel.parts:raise ValueError('unsafe path')
                if name=='lib' and str(rel)!='libvosk.so':continue
                out=stage/rel
                out.parent.mkdir(parents=True,exist_ok=True)
                with z.open(entry) as source,out.open('wb') as target:
                    shutil.copyfileobj(source,target)
    for path in ('am/final.mdl','conf/model.conf','libvosk.so'):
        if not (stage/path).is_file():raise ValueError(path)
    c.CDLL(str(stage/'libvosk.so'))
    (stage/'ready').touch()
    stage.rename(MODEL)
    for f in ('lib.zip','pl.zip'):(ROOT/f).unlink()

def phrases():
    base = """[unk]|nie|nie zmieniaj|anuluj|cofnij|cofnij zmianę|pomoc|jeszcze trochę|jeszcze raz
zimno mi|gorąco mi|ciepło mi|jest mi zimno|jest mi za gorąco|cieplej|chłodniej|zimniej|grzej|schłodź auto
podnieś temperaturę|obniż temperaturę|zwiększ temperaturę|zmniejsz temperaturę|zrób cieplej|zrób chłodniej
głośniej|ciszej|ścisz radio|podgłośnij radio|ścisz muzykę|podgłośnij muzykę|przycisz muzykę|zwiększ głośność|zmniejsz głośność
jaka jest głośność|pokaż temperatury|jaka jest temperatura|ile jest stopni|zapamiętaj temperatury|przywróć moje temperatury
wyrównaj temperatury|zamień temperatury|tryb komfort|tryb ciepły|tryb chłodny|dla pasażera|u kierowcy|u pasażera|w obu strefach"""
    out=base.replace('\n','|').split('|')
    for n in ('osiemnaście','dziewiętnaście','dwadzieścia','dwadzieścia jeden','dwadzieścia dwa','dwadzieścia trzy','dwadzieścia cztery','dwadzieścia pięć','dwadzieścia sześć','dwadzieścia siedem','dwadzieścia osiem'):
        out.extend(('ustaw '+n+' stopni','ustaw temperaturę na '+n+' stopnie',n+' i pół'))
    for n in ('pół stopnia','jeden stopień','półtora stopnia','dwa stopnie','trzy stopnie'):
        out.extend(('cieplej o '+n,'chłodniej o '+n))
    for zone in ('u kierowcy','u pasażera','w obu strefach'):
        for action in ('zrób cieplej','zrób chłodniej','podnieś temperaturę','obniż temperaturę','ustaw dwadzieścia dwa stopnie'):
            out.extend((action+' '+zone,zone+' '+action))
    out.extend(('jest mi za zimno','czy możesz zrobić cieplej','zmień temperaturę na dwadzieścia jeden','daj trochę głośniej','ścisz mi muzykę','przycisz trochę radio','pokaż temperaturę','cofnij ostatnią zmianę','proszę','trochę','nie rób tego'))
    return out

def candidate(result):
    words=result.get('result',[])
    scores=[w.get('conf',0) for w in words]
    text=result.get('text','').strip()
    ok=bool(text and scores and '[unk]' not in text and min(scores)>=0.68 and sum(scores)/len(scores)>=0.82)
    return dict(text=text,ok=ok)

def best_mic(pcm,rate):
    # Compare speech-band level variation against the steady cabin noise floor.
    def score(samples):
        step=rate//25
        power=sorted(sum(v*v for v in samples[i:i+step])/step for i in range(0,len(samples)-step+1,step))
        if not power:return 0
        low=power[len(power)//5]
        high=power[len(power)*9//10]
        if high<10000:return 0
        clipped=sum(abs(x)>32000 for x in samples)/len(samples)
        return (high+2500)/(low+2500)/(1+100*clipped)
    left,right=pcm[::2],pcm[1::2]
    return right if score(right)>max(2,1.35*score(left)) else left

def recognize():
    lib=c.CDLL(str(MODEL/'libvosk.so'))
    P,S,I,F=c.c_void_p,c.c_char_p,c.c_int,c.c_float
    def func(name,res,*args):
        f=getattr(lib,'vosk_'+name);f.restype=res;f.argtypes=list(args);return f
    func('set_log_level',None,I)(-1)
    model=func('model_new',P,S)(os.fsencode(MODEL))
    if not model:raise ValueError('model')
    with wave.open('/run/bimmer-voice-pl/voice.wav','rb') as f:
        rate=f.getframerate()
        if rate not in (16000,24000) or f.getsampwidth()!=2 or f.getnchannels() not in (1,2):raise ValueError('audio')
        pcm=array.array('h',f.readframes(rate*5))
        if f.getnchannels()==2:pcm=best_mic(pcm,rate)
    if rate==24000:
        pcm=array.array('h',((pcm[i]+pcm[i+1])//2 for i in range(0,len(pcm)-1) if i%3!=2))
    data=pcm.tobytes()
    def decode(rec):
        if not rec:raise ValueError('recognizer')
        try:
            func('recognizer_set_words',None,P,I)(rec,1)
            if func('recognizer_accept_waveform',I,P,S,I)(rec,data,len(data))<0:
                raise ValueError('waveform')
            return candidate(json.loads(func('recognizer_final_result',S,P)(rec)))
        finally:
            func('recognizer_free',None,P)(rec)
    main=decode(func('recognizer_new',P,P,F)(model,16000))
    # A second pass may confirm the words, never invent a different command.
    if not main['ok'] and main['text'] and (MODEL/'graph/HCLr.fst').is_file() and hasattr(lib,'vosk_recognizer_new_grm'):
        grammar=json.dumps(phrases(),ensure_ascii=False).encode('utf-8')
        try:
            second=decode(func('recognizer_new_grm',P,P,F,S)(model,16000,grammar))
            main['ok']=second['ok'] and second['text']==main['text']
            if second['ok'] and not main['ok']:main['alternative']=second['text']
        except (ValueError,TypeError):
            pass
    print(json.dumps(main))
    func('model_free',None,P)(model)

if __name__=='__main__':
    if sys.argv[1]=='install':install()
    elif sys.argv[1]=='recognize':recognize()
