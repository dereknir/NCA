"""本機試聽頁: render.py 接好的音檔 + 每個接點前後幾秒單獨播 + 「可以／要修」和備註, 一鍵複製

    python page.py <render.py 的輸出資料夾>      → <資料夾>/index.html (音檔不上傳)
"""
import html, json, sys
from pathlib import Path
from render import plans
HERE = Path(__file__).parent
OUT = Path(sys.argv[1])
mmss = lambda t: f'{int(t // 60)}:{int(t % 60):02d}'
E = html.escape

def name(m, side):
    if m['fill']: return {'intro': '前奏', 'inter': '間奏', 'outro': '尾奏'}[m['fill']]
    return f"第 {(m['to'] if side == 'a' else m['from']) + 1} 句"
def who(m): return '錄音室版' if m['studio'] else '現場'

songs = []
for p in plans():
    f = OUT / f"{p['id']}.json"; g = HERE / 'final' / f"{p['id']}.json"
    if not f.exists(): continue
    d = json.loads(f.read_text(encoding='utf-8')); q = json.loads(g.read_text(encoding='utf-8')) if g.exists() else {'joins': []}
    M = d['marks']; J = {r['i']: r for r in q['joins']}; flags = q.get('flags', {})
    bar = ''.join(f"<button class='sg {'st' if m['studio'] else 'lv'}' style='flex:{max(1.2, (M[i + 1]['t'] if i + 1 < len(M) else d['len']) - m['t']):.1f}' data-at='{m['t']:.2f}' title='{who(m)}　{mmss(m['t'])}'>{E(name(m, 'b') if m['fill'] else (str(m['from'] + 1) if m['from'] == m['to'] else str(m['from'] + 1) + '–' + str(m['to'] + 1)))}</button>" for i, m in enumerate(M))
    rows = []
    for i in range(1, len(M)):
        a, b = M[i - 1], M[i]; note = flags.get(str(i), [])
        la = '' if a['fill'] else p['lines'][a['to']]['ja']; lb = '' if b['fill'] else p['lines'][b['from']]['ja']
        rows.append(f"""<li data-n="{i}"><div class="go"><button class="jp" data-at="{max(0, b['t'] - 4):.2f}" data-end="{b['t'] + 4:.2f}">▶ {mmss(b['t'])}</button><button class="jp s" data-at="{max(0, b['t'] - 1.5):.2f}" data-end="{b['t'] + 1.5:.2f}">近</button></div>
<div class="tx"><p><b class="{'st' if a['studio'] else 'lv'}">{who(a)}</b> {name(a, 'a')} → <b class="{'st' if b['studio'] else 'lv'}">{who(b)}</b> {name(b, 'b')}</p><p class="ly" lang="ja">{E(la) or '—'}　／　{E(lb) or '—'}</p>{'<p class="wn">' + '、'.join(E(x) for x in note) + '</p>' if note else ''}</div>
<div class="rt"><label><input type="radio" name="{p['id']}-{i}" value="可以">可以</label><label><input type="radio" name="{p['id']}-{i}" value="要修">要修</label><input class="nt" aria-label="備註" placeholder="備註"></div></li>""")
    cues = [[t, l, 0 if m['studio'] else 1] for m in M for l, t in m['cues']]
    songs.append(f"""<section data-id="{p['id']}" data-song="{E(p['title'])}" data-cues='{json.dumps(cues)}'><h2 lang="ja">{E(p['title'])}</h2>
<p class="mt">{mmss(d['len'])}　現場 {p['live']}／{p['lines'].__len__()} 句　接點 {len(M) - 1} 個</p>
<audio controls preload="none" src="{p['id']}.m4a"></audio><div class="bar">{bar}</div><p class="now" lang="ja"></p>
<details><summary>接點</summary><ol>{''.join(rows)}</ol></details><textarea aria-label="整首的感想" placeholder="整首的感想"></textarea>
<script type="application/json" class="ln">{json.dumps([l['ja'] for l in p['lines']], ensure_ascii=False).replace('</', '<\\/')}</script></section>""")
css = """:root{color-scheme:dark}body{margin:0;background:#15161b;color:#e8e6df;font:15px/1.6 system-ui,"PingFang TC","Microsoft JhengHei",sans-serif}
main{max-width:860px;margin:0 auto;padding:28px 16px 110px}h1{font-size:20px;margin:0 0 4px}h2{font-size:18px;margin:0}p{margin:0}
.key{color:#a5a39b;font-size:13px;margin:0 0 20px}.key b{margin-right:14px}
section{border-top:1px solid #34363f;padding:20px 0 24px}.mt{color:#a5a39b;font-size:13px;font-variant-numeric:tabular-nums;margin:2px 0 10px}
audio{width:100%;height:36px;display:block}.bar{display:flex;gap:2px;margin-top:8px}.sg{min-width:0;overflow:hidden;white-space:nowrap;border:0;font:12px/26px inherit;padding:0 3px;cursor:pointer;color:#15161b;border-radius:2px}
.sg.lv{background:#e3b663}.sg.st{background:#7f8aa3}b.lv{color:#e3b663}b.st{color:#a3aec6}.now{min-height:1.6em;font-size:14px;margin-top:6px}
summary{cursor:pointer;margin-top:6px;color:#c9c6bc}ol{list-style:none;margin:6px 0 0;padding:0}li{display:grid;grid-template-columns:auto 1fr auto;gap:4px 14px;align-items:center;padding:9px 0;border-top:1px solid #272932}
.jp{font:13px inherit;font-variant-numeric:tabular-nums;color:#e8e6df;background:#262832;border:1px solid #3d404c;border-radius:3px;padding:6px 10px;cursor:pointer;min-width:74px}.jp.s{min-width:0;margin-left:4px}.go{white-space:nowrap}
.tx{font-size:14px;min-width:0}.ly{color:#a5a39b;font-size:13px;overflow-wrap:anywhere}.wn{color:#d99477;font-size:12px}.rt{display:flex;gap:10px;align-items:center;font-size:13px}.rt label{white-space:nowrap;cursor:pointer}
.nt,textarea{font:13px inherit;color:#e8e6df;background:#101116;border:1px solid #3d404c;border-radius:3px;padding:6px 8px}.nt{width:170px}textarea{width:100%;box-sizing:border-box;margin-top:12px;min-height:40px}
button:focus-visible,summary:focus-visible,input:focus-visible,textarea:focus-visible{outline:2px solid #e3b663;outline-offset:2px}
footer{position:fixed;inset:auto 0 0 0;background:#1d1f27;border-top:1px solid #34363f;padding:10px 16px;display:flex;gap:14px;justify-content:center;align-items:center}footer button{font:14px inherit;background:#e3b663;color:#15161b;border:0;border-radius:3px;padding:8px 20px;cursor:pointer}
@media(max-width:640px){li{grid-template-columns:auto 1fr}.rt{grid-column:1/-1}.nt{flex:1;width:auto}}"""
js = """const $=(s,r=document)=>[...r.querySelectorAll(s)];let stop=null;const K='partial-live-listen',S=JSON.parse(localStorage.getItem(K)||'{}');
document.addEventListener('click',e=>{const b=e.target.closest('[data-at]');if(!b)return;const a=b.closest('section').querySelector('audio');$('audio').forEach(x=>x!==a&&x.pause());stop=b.dataset.end?{a,t:+b.dataset.end}:null;const go=()=>{a.currentTime=+b.dataset.at;a.play()};a.readyState?go():(a.addEventListener('loadedmetadata',go,{once:true}),a.load())});
$('audio').forEach(a=>{const s=a.closest('section'),C=JSON.parse(s.dataset.cues),L=JSON.parse(s.querySelector('.ln').textContent),N=s.querySelector('.now');setInterval(()=>{if(a.paused)return;if(stop&&stop.a===a&&a.currentTime>=stop.t){a.pause();stop=null}let k=-1;C.forEach((c,i)=>{if(c[0]<=a.currentTime+.05)k=i});N.textContent=k<0?'':(C[k][2]?'現場':'錄音室版')+'　'+(C[k][1]+1)+'　'+L[C[k][1]]},60);a.addEventListener('seeking',()=>{if(stop&&stop.a===a&&(a.currentTime<stop.t-9||a.currentTime>stop.t))stop=null})});
const all=()=>$('section').map(s=>({s,id:s.dataset.id,li:$('li',s),ta:s.querySelector('textarea')}));
const save=()=>{const o={};all().forEach(x=>{const j={};x.li.forEach(l=>{const v=l.querySelector('input:checked')?.value||'',n=l.querySelector('.nt').value;if(v||n)j[l.dataset.n]=[v,n]});o[x.id]={j,t:x.ta.value}});localStorage.setItem(K,JSON.stringify(o))};
all().forEach(x=>{const o=S[x.id];if(!o)return;x.ta.value=o.t||'';x.li.forEach(l=>{const v=o.j[l.dataset.n];if(!v)return;$('input[type=radio]',l).forEach(r=>r.checked=r.value===v[0]);l.querySelector('.nt').value=v[1]})});document.addEventListener('input',save);
document.getElementById('cp').onclick=async()=>{const out=[];all().forEach(x=>{const r=x.li.map(l=>{const v=l.querySelector('input:checked')?.value||'',n=l.querySelector('.nt').value.trim();return v||n?'  '+l.querySelector('.jp').textContent.slice(2)+' '+l.querySelector('.tx p').textContent+'：'+v+(n?'｜'+n:''):''}).filter(Boolean);const t=x.ta.value.trim();if(r.length||t)out.push(x.s.dataset.song+(t?'：'+t:'')+(r.length?'\\n'+r.join('\\n'):''))});const t=out.join('\\n');try{await navigator.clipboard.writeText(t)}catch(e){const a=document.createElement('textarea');a.value=t;document.body.append(a);a.select();document.execCommand('copy');a.remove()}document.getElementById('st').textContent=out.length?'已複製 '+out.length+' 首':'還沒有評語'};"""
(OUT / 'index.html').write_text(f"""<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>未完 Live 試聽</title><style>{css}</style>
<main><h1>未完 Live 試聽</h1><p class="key"><b class="lv">現場</b><b class="st">錄音室版</b></p>{''.join(songs)}</main><footer><span id="st"></span><button id="cp">複製清單</button></footer><script>{js}</script></html>""", encoding='utf-8')
print(OUT / 'index.html', len(songs), '首')
