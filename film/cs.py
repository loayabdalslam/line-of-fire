# contact sheet of filmed shots: cs.py out.jpg step shot...   (every <step> frames, 8 across)
import sys, subprocess as sp, os
from PIL import Image
o,step,ss=sys.argv[1],int(sys.argv[2]),sys.argv[3:]; H=os.path.dirname(os.path.abspath(__file__)); R=[]
for s in ss:
    f=s if os.path.exists(s) else f'{H}/out/{s}.mp4'
    b=sp.run(['ffmpeg','-v','error','-i',f,'-vf',f"select='not(mod(n\\,{step}))',scale=320:180",'-fps_mode','vfr','-f','rawvideo','-pix_fmt','rgb24','-'],capture_output=True).stdout; k=320*180*3; R.append([Image.frombytes('RGB',(320,180),b[i:i+k]) for i in range(0,len(b)//k*k,k)])
rows=sum((len(r)+5)//6 for r in R); im=Image.new('RGB',(1920,180*rows)); y=0
for r in R:
    for i,x in enumerate(r): im.paste(x,(i%6*320,(y+i//6)*180))
    y+=(len(r)+5)//6
im.save(o,quality=86)
