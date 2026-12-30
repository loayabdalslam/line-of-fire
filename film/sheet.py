# contact sheet: sheet.py out.jpg cols files...
import sys
from PIL import Image
o,c,f=sys.argv[1],int(sys.argv[2]),sys.argv[3:]
w,h=2000//c,int(2000/c*9/16); s=Image.new('RGB',(w*c,h*((len(f)+c-1)//c)))
for i,p in enumerate(f): s.paste(Image.open(p).resize((w,h)),(i%c*w,i//c*h))
s.save(o,quality=88)
