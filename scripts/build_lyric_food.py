#!/usr/bin/env python3
"""
build_lyric_food.py — 歌詞宇宙「食物與飲料」那一格的圖 → public/img/lyric-universe/food.webp
一樣一格 32x32, 排成一列, 順序就是 analyze_lyrics.py 裡 FOODS 的順序。
有扭蛋小物的, 從收藏冊的縮圖縮成 32 格; 沒有的照同一種細度畫在下面 (OWN)。
FOODS 多了一樣才要重跑: python scripts/build_lyric_food.py   (要 Pillow)
"""
import ast,json,math
from pathlib import Path
from PIL import Image

ROOT=Path(__file__).parent.parent
OUT=ROOT/'public'/'img'/'lyric-universe'/'food.webp'
HEX=lambda h:tuple(int(h[i:i+2],16) for i in (1,3,5))+(255,)
def blank(): return Image.new('RGBA',(32,32))
def ball(im,cx,cy,rx,ry,cols,lx=-.45,ly=-.5,mask=None):
    """平塗的球: cols 亮→暗, 光從左上"""
    for y in range(32):
        for x in range(32):
            u,v=(x+.5-cx)/rx,(y+.5-cy)/ry; d=u*u+v*v
            if d<=1 and (mask is None or mask(x,y)):
                t=math.hypot(u-lx,v-ly)/1.62
                im.putpixel((x,y),HEX(cols[min(len(cols)-1,int(t*len(cols)))]))
def rows(im,x,y,txt,pal):
    for j,r in enumerate(txt.strip('\n').split('\n')):
        for i,c in enumerate(r):
            if c in pal: im.putpixel((x+i,y+j),HEX(pal[c]))
RED=['#ffb3b0','#f0525a','#cf2440','#97152f','#6d0f28']
def stem(im,pts,c='#5d3a22'):
    for x,y in pts: im.putpixel((x,y),HEX(c))
def leaf(im,x,y): rows(im,x,y,'..aab\n.aabb\naabbc\n.bcc.',{'a':'#8fd16a','b':'#5aa648','c':'#2f7038'})
def cherry():
    im=blank()
    ball(im,9,23,6,5.6,RED); ball(im,22,24,6.4,6,RED)
    stem(im,[(10,17),(10,16),(11,15),(11,14),(12,13),(12,12),(13,11),(14,10),(15,9),(16,8),(17,7)]); stem(im,[(21,18),(21,17),(21,16),(20,15),(20,14),(19,13),(19,12),(18,11),(18,10),(17,9),(17,8)])
    leaf(im,18,4); return im
def apple():
    im=blank(); ball(im,12,19.5,8,9,RED); ball(im,19,19.5,8.6,9,['#f0525a','#f0525a','#cf2440','#97152f','#6d0f28'],-.9,-.5)
    for x in range(13,19): im.putpixel((x,11),HEX('#97152f'))
    stem(im,[(15,11),(15,10),(15,9),(16,8),(16,7)]); leaf(im,18,5); return im
def peach():
    im=blank(); C=['#fff0dc','#ffcfb4','#ffa796','#f4797f','#c9506a']
    ball(im,15.5,18,11,10.5,C)
    for y in range(8,24): im.putpixel((int(19-abs(y-15)*.22),y),HEX('#e0686f'))
    leaf(im,17,4); rows(im,11,5,'aab..\nbbbb.\n.bccc',{'a':'#8fd16a','b':'#5aa648','c':'#2f7038'}); return im
def ice():
    im=blank()
    for y in range(17,31):
        h=(30-y)*.5+.6
        for x in range(32):
            if abs(x+.5-16)<=h: im.putpixel((x,y),HEX('#a8652c' if (x+y)%4==0 or (x-y)%4==0 else '#e9b264' if x<17 else '#cf9147'))
    ball(im,16,11,8.6,8.6,['#fffdf2','#fff3cf','#f3dca4','#d8b778'])
    for x in range(8,24): im.putpixel((x,17),HEX('#d8b778')); im.putpixel((x,18),HEX('#a8652c')) if 9<x<22 else None
    for x,y in((9,18),(13,19),(18,19),(22,18)): im.putpixel((x,y),HEX('#f3dca4'))
    return im
def chips():
    im=blank()
    for y in range(3,30):
        w=9-(1 if 7<y<12 else 0)+(1 if 18<y<26 else 0)
        for x in range(32):
            k=x+.5-16
            if abs(k)<=w:
                edge=y<6 or y>26
                c='#f6c945' if k<-w+3 else '#e9a72c' if k<w-3 else '#b97318'
                if edge: c='#f7e6b0' if x%2 else '#c99a45'
                im.putpixel((x,y),HEX(c))
    for y in range(8,13):
        for x in range(10,22): im.putpixel((x,y),HEX('#d23b36' if y<12 else '#9d2230'))
    rows(im,11,9,'a.aa.a.aaa\na.a..a.a.a',{'a':'#fff3cf'})
    ball(im,16,20,6,4.6,['#fff0b8','#f9d878','#d99b34'])
    for x,y in((13,19),(17,21),(19,18),(15,22)): im.putpixel((x,y),HEX('#b97318'))
    return im
def jam():
    im=blank()
    for y in range(9,30):
        for x in range(7,25):
            if (y in(9,29)) and x in(7,24): continue
            k=x-7; c='#f0525a' if 2<=k<4 else '#cf2450' if k<13 else '#8f1440'
            if k==0 or k==17: c='#e6f2f5' if k==0 else '#9fb6c6'
            if y<12: c='#e6f2f5' if k<13 else '#b4cad6'
            if y==29: c='#9fb6c6'
            im.putpixel((x,y),HEX(c))
    for y in range(3,9):
        for x in range(8,24):
            if y==3 and x in(8,23): continue
            im.putpixel((x,y),HEX('#9398b4' if x>18 else '#d5d8e9' if x<12 else '#bec2da') if y!=8 else HEX('#6c718e'))
    for y in range(16,25):
        for x in range(10,22): im.putpixel((x,y),HEX('#fff6e2' if x<19 else '#e6d5b8'))
    ball(im,14,21,2.4,2.4,RED); ball(im,18,20,2.4,2.4,RED); im.putpixel((16,17),HEX('#5aa648')); im.putpixel((17,17),HEX('#5aa648'))
    return im
def chicken():
    im=blank(); C=['#ffd58a','#eda143','#c9732a','#8f4719']
    ball(im,13,13,9.5,9,C); ball(im,17,18,6,5.5,C,-1,-1)
    for x,y in((8,8),(12,6),(16,9),(10,13),(15,14),(19,12),(13,18),(18,18),(7,15)): im.putpixel((x,y),HEX('#ffe6b0')); im.putpixel((x+1,y+1),HEX('#a85a20'))
    for n in range(6):
        for m in(0,1,2): im.putpixel((21+n,20+n+m-1),HEX(['#fff8ea','#f0e2c8','#c9b48f'][m]))
    for x,y in((26,24),(27,24),(28,25),(28,26),(26,27),(27,28),(27,27),(27,26),(26,26),(26,25),(27,25),(25,26),(25,27),(26,28)): im.putpixel((x,y),HEX('#fff8ea' if x+y<53 else '#d8c6a4'))
    return im
OWN={'揚鶏':chicken,'ジャム':jam,'さくらんぼ':cherry,'リンゴ':apple,'ピーチ':peach,'アイスクリン':ice,'ポテチ':chips}
d=json.load(open(ROOT/'public'/'gacha'/'objects.json',encoding='utf-8')); ids=[o['id'] for o in d['objects']]; cols=d['cols']
A=Image.open(ROOT/'public'/'gacha'/'obj'/'atlas.png').convert('RGBA'); T=A.width//cols
src=(ROOT/'scripts'/'analyze_lyrics.py').read_text(encoding='utf-8')
FOODS=next(ast.literal_eval(n.value) for n in ast.parse(src).body if isinstance(n,ast.Assign) and n.targets[0].id=='FOODS')
foods=[dict(name=k,obj=v[1],art=i) for i,(k,v) in enumerate(FOODS.items())]
sheet=Image.new('RGBA',(32*(max(f['art'] for f in foods)+1),32))
for n,f in enumerate(foods):
    if f['name'] not in OWN:
        k=ids.index(f['obj']); c=A.crop((k%cols*T,k//cols*T,k%cols*T+T,k//cols*T+T)); s=c.convert('RGBa').resize((32,32),Image.BOX).convert('RGBA'); s.putalpha(s.getchannel('A').point(lambda v:255 if v>110 else 0))
    else: s=OWN[f['name']]()
    sheet.paste(s,(32*f['art'],0))
q=sheet.convert('RGB').quantize(96,dither=0).convert('RGB'); q.putalpha(sheet.getchannel('A'))
OUT.parent.mkdir(parents=True,exist_ok=True); q.save(OUT,lossless=True,quality=100,method=6); print(f'✓ {OUT.relative_to(ROOT)}  {len(foods)} 樣 / {OUT.stat().st_size} bytes')
