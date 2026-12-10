import json, html
from pathlib import Path
HERE = Path(__file__).parent
OUT = Path.home() / 'Downloads' / 'NCA-live-length'
meta = json.load(open(HERE / 'tl-meta.json'))
fl = {s['id']: s for s in json.load(open(Path(__file__).resolve().parents[3] / 'src/data/full_live.json'))['songs']}
f = lambda t: f"{int(t // 60)}:{int(t % 60):02d}"
COL = {'歌': '#6ea8ff', '前奏': '#e8c94a', '間奏': '#e8c94a', '尾奏': '#e8c94a'}
order = sorted(meta, key=lambda k: -(meta[k]['lenT'] - meta[k]['lenA']))
rows = []
for sid in order:
    d = meta[sid]; lines = fl[sid]['lines']; T = d['T']
    bar = ''.join(f"<button class='sg {'fill' if s['role'] != '歌' else ''}' style='flex:{max(s['len'], 1.5)}' data-t='{s['t']}' title='{s['role']} {s['len']}s'>{s['role'] if s['role'] != '歌' else str(s['from'] + 1) + '–' + str(s['to'] + 1)}</button>" for s in T)
    barA = ''.join(f"<button class='sg' style='flex:{max(s['len'], 1.5)}' data-t='{s['t']}'>{s['from'] + 1}–{s['to'] + 1}</button>" for s in d['A'])
    js = []
    for i in range(1, len(T)):
        a, b = T[i - 1], T[i]
        what = f"{a['role'] if a['role'] != '歌' else '第 ' + str(a['to'] + 1) + ' 句'} → {b['role'] if b['role'] != '歌' else '第 ' + str(b['from'] + 1) + ' 句'}"
        lyr = html.escape(lines[b['from']]['ja']) if b['role'] == '歌' else ('（長片的現場）' if b.get('long') else '（另一支現場片段）')
        js.append(f"<tr data-j='{i}'><td><button class='jp' data-t='{max(0, b['t'] - 6):.1f}'>▶ {f(b['t'])}</button></td><td>{what}<br><small>{lyr}</small></td>"
                  f"<td><select><option value=''>—</option><option>完美</option><option>差一點</option><option>聽得出</option><option>有問題</option></select></td><td><input placeholder='哪裡不對'></td></tr>")
    holes = ' ／ '.join(f"{h['at']} {h['len']} 秒" for h in d['holes']) or '沒有'
    pct = lambda x: f"{x / d['dur'] * 100:.0f}%"
    rows.append(f"""<section data-song="{html.escape(d['title'])}">
<h2>{html.escape(d['title'])}</h2>
<p class="len">原版 <b>{f(d['dur'])}</b>　現在 <b>{f(d['lenA'])}</b> <i>{pct(d['lenA'])}</i>　→　新版 <b class="new">{f(d['lenT'])}</b> <i>{pct(d['lenT'])}</i></p>
<div class="pl"><span>新版</span><audio controls preload="none" src="{sid}-T.m4a"></audio></div><div class="bar">{bar}</div>
<div class="pl"><span>現在</span><audio controls preload="none" src="{sid}-A.m4a"></audio></div><div class="bar old">{barA}</div>
<p class="hole">現場片段裡找不到、還補不了的：{holes}</p>
<details><summary>新版的 {len(T) - 1} 個接點（每個從接點前 6 秒開始播）</summary><table>{''.join(js)}</table></details>
<textarea placeholder="這首整體的感想"></textarea>
</section>""")
page = f"""<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>完整 Live 長度對照</title>
<style>
body{{margin:0;background:#0d0c16;color:#e9e6f5;font:15px/1.6 -apple-system,"PingFang TC",sans-serif}}
main{{max-width:860px;margin:0 auto;padding:24px 16px 120px}}
h1{{font-size:22px;margin:0 0 6px}} h2{{font-size:18px;margin:0 0 4px}}
.lead{{color:#a9a3c4;margin:0 0 20px}}
section{{border:1px solid #2b2647;background:#14122a;padding:16px;margin:0 0 18px;border-radius:6px}}
.len{{margin:0 0 10px;color:#a9a3c4}} .len b{{color:#e9e6f5;font-variant-numeric:tabular-nums}} .len .new{{color:#e8c94a}} .len i{{font-style:normal;font-size:12px}}
.pl{{display:flex;align-items:center;gap:10px;margin-top:8px}} .pl span{{width:34px;color:#a9a3c4;font-size:13px}} audio{{flex:1;height:34px;min-width:0}}
.bar{{display:flex;gap:2px;margin:6px 0 0 44px}} .sg{{min-width:0;overflow:hidden;white-space:nowrap;font:11px/22px inherit;color:#0d0c16;background:#6ea8ff;border:0;padding:0 2px;cursor:pointer;border-radius:2px}}
.sg.fill{{background:#e8c94a}} .bar.old .sg{{background:#5a5680;color:#e9e6f5}}
.hole{{color:#a9a3c4;font-size:13px;margin:10px 0 6px}}
details{{margin-top:6px}} summary{{cursor:pointer;color:#c9c3e6}}
table{{width:100%;border-collapse:collapse;margin-top:8px}} td{{padding:6px 6px 6px 0;border-top:1px solid #2b2647;vertical-align:top;font-size:13px}} small{{color:#8f89ad}}
.jp{{font:12px inherit;color:#e9e6f5;background:#241f45;border:1px solid #3b335f;padding:4px 8px;border-radius:3px;cursor:pointer;white-space:nowrap}}
select,input,textarea{{font:13px inherit;color:#e9e6f5;background:#0d0c16;border:1px solid #3b335f;border-radius:3px;padding:4px 6px}} td input{{width:100%;box-sizing:border-box}}
textarea{{width:100%;box-sizing:border-box;margin-top:10px;min-height:44px}}
.copy{{position:fixed;left:0;right:0;bottom:0;background:#14122a;border-top:1px solid #2b2647;padding:10px 16px;display:flex;gap:12px;justify-content:center;align-items:center}}
.copy button{{font:14px inherit;color:#0d0c16;background:#e8c94a;border:0;padding:8px 18px;border-radius:4px;cursor:pointer}}
.key{{display:flex;gap:16px;font-size:12px;color:#a9a3c4;margin:0 0 18px}} .key i{{display:inline-block;width:12px;height:12px;border-radius:2px;margin-right:5px;vertical-align:-1px}}
</style><main>
<h1>完整 Live 長度對照</h1>
<p class="lead">新版把短片之間少掉的前奏、間奏、尾奏補回來，讓長度接近原版。排在越上面的補得越多。</p>
<div class="key"><span><i style="background:#6ea8ff"></i>原本就有的段落（數字是第幾句）</span><span><i style="background:#e8c94a"></i>這次補進來的前奏／間奏／尾奏</span></div>
{''.join(rows)}
</main><div class="copy"><span id="st"></span><button id="cp">複製我的評語</button></div>
<script>
document.addEventListener('click',e=>{{const b=e.target.closest('[data-t]');if(!b)return;const s=b.closest('section');const a=b.closest('.bar')?b.closest('.bar').previousElementSibling.querySelector('audio'):s.querySelector('audio');document.querySelectorAll('audio').forEach(x=>x!==a&&x.pause());a.currentTime=+b.dataset.t;a.play();}});
document.getElementById('cp').onclick=()=>{{let out=[];document.querySelectorAll('section').forEach(s=>{{let l=[];s.querySelectorAll('tr').forEach(r=>{{const v=r.querySelector('select').value,n=r.querySelector('input').value.trim();if(v||n)l.push('  '+r.children[1].firstChild.textContent+' ('+r.querySelector('.jp').textContent.slice(2)+') → '+(v||'')+(n?'｜'+n:''));}});const t=s.querySelector('textarea').value.trim();if(l.length||t)out.push(s.dataset.song+(t?'：'+t:'')+'\\n'+l.join('\\n'));}});const txt=out.join('\\n');const done=()=>document.getElementById('st').textContent='已複製 '+out.length+' 首';navigator.clipboard.writeText(txt).then(done,()=>{{const ta=document.createElement('textarea');ta.value=txt;document.body.append(ta);ta.select();document.execCommand('copy');ta.remove();done();}});}};
</script>"""
(OUT / 'index.html').write_text(page, encoding='utf-8')
print('ok', len(meta), 'songs')
