"""One-shot Polish speech, synchronous eSpeak NG C API, no sound device access."""
import ctypes as c
import os, sys, hashlib, shutil, wave, zipfile
from pathlib import Path
from array import array

ROOT=Path('/var/opt/bimmer-voice-pl/state')
ENGINE=ROOT/'tts-024'
WAV=Path('/run/bimmer-voice-pl/reply.wav')
SHA='08721baf27d13d461f6be6eed9a65277e70d68234ff484fd8b9897b222cdcb6d'

def install():
    archive=ROOT/'tts.zip'
    stage=ROOT/'tts-install'
    with archive.open('rb') as f:
        h=hashlib.sha256()
        for data in iter(lambda:f.read(65536),b''):h.update(data)
    if h.hexdigest()!=SHA:
        archive.unlink()
        raise ValueError('checksum')
    if stage.exists():shutil.rmtree(stage)
    stage.mkdir(mode=0o700)
    with zipfile.ZipFile(archive) as z:
        if sum(e.file_size for e in z.infolist())>100*1024*1024:raise ValueError('size')
        for e in z.infolist():
            rel=Path(e.filename)
            if rel.is_absolute() or '..' in rel.parts:raise ValueError('path')
            if e.is_dir():continue
            dst=stage/rel
            dst.parent.mkdir(parents=True,exist_ok=True)
            with z.open(e) as src,dst.open('wb') as out:shutil.copyfileobj(src,out)
    # Verify that this unit can actually synthesize Polish before publishing.
    speak(stage,'Gotowe.')
    (stage/'ready').touch()
    stage.rename(ENGINE)
    archive.unlink()

def speak(root,text,speed=158):
    if not text or len(text)>180:raise ValueError('length')
    data=next(root.rglob('espeak-ng-data'))
    libpath=next(root.rglob('libespeak-ng.so*'))
    lib=c.CDLL(str(libpath))
    P,I,S=c.c_void_p,c.c_int,c.c_char_p
    def fn(name,result,*args):
        f=getattr(lib,'espeak_'+name)
        f.argtypes=list(args);f.restype=result
        return f
    rate=fn('Initialize',I,I,I,S,I)(2,60,os.fsencode(data.parent),0x8000)
    if rate<8000 or rate>48000:raise ValueError('rate')
    samples=array('h')
    callback=c.CFUNCTYPE(I,P,I,P)
    @callback
    def collect(buf,n,events):
        if buf and n>0:
            if len(samples)+n>rate*8:return 1
            samples.frombytes(c.string_at(buf,n*2))
        return 0
    fn('SetSynthCallback',None,callback)(collect)
    if fn('SetVoiceByName',I,S)(b'pl')!=0:raise ValueError('pl')
    fn('SetParameter',I,I,I,I)(1,speed if speed in (135,158,183) else 158,0)
    raw=text.encode('utf8')
    result=fn('Synth',I,S,c.c_size_t,c.c_uint,I,c.c_uint,c.c_uint,P,P)(raw,len(raw)+1,0,1,0,1,None,None)
    if result or len(samples)<rate//10 or max(map(abs,samples))<100:raise ValueError('speech')
    return rate,samples

def write(rate,samples,dest):
    # Same 48 kHz stereo format as the working start cue.
    frames=len(samples)*48000//rate
    gain=min(3,21500/max(1,max(map(abs,samples))))
    out=array('h')
    for i in range(frames):
        j,r=divmod(i*rate,48000)
        x=int(gain*(samples[j]*(48000-r)+samples[min(j+1,len(samples)-1)]*r)/48000)
        out.append(x);out.append(x)
    tmp=dest.with_suffix('.tmp')
    with wave.open(str(tmp),'wb') as w:
        w.setparams((2,2,48000,0,'NONE','not compressed'));w.writeframes(out.tobytes())
    os.chmod(tmp,0o644)
    os.replace(tmp,dest)
    return frames//48

if __name__=='__main__':
    if sys.argv[1]=='install':install()
    elif sys.argv[1]=='say':print(write(*speak(ENGINE,sys.argv[2],int(sys.argv[3]) if len(sys.argv)>3 else 158),WAV))
