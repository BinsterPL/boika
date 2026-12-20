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
        if f.getnchannels()==2:pcm=pcm[::2]
    if rate==24000:
        pcm=array.array('h',((pcm[i]+pcm[i+1])//2 for i in range(0,len(pcm)-1) if i%3!=2))
    rec=func('recognizer_new',P,P,F)(model,16000)
    if not rec:raise ValueError('recognizer')
    func('recognizer_set_words',None,P,I)(rec,1)
    data=pcm.tobytes()
    func('recognizer_accept_waveform',I,P,S,I)(rec,data,len(data))
    result=json.loads(func('recognizer_final_result',S,P)(rec))
    words=result.get('result',[])
    if not words or min(w.get('conf',0) for w in words)<0.68 or sum(w['conf'] for w in words)/len(words)<0.82:
        print('')
    else:
        print(result['text'].encode('utf8').decode('utf8'))
    func('recognizer_free',None,P)(rec)
    func('model_free',None,P)(model)

if __name__=='__main__':
    if sys.argv[1]=='install':install()
    elif sys.argv[1]=='recognize':recognize()
