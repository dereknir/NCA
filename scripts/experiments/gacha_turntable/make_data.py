"""把清單寫成 data.js (檢視頁用 <script> 讀, 直接開檔案也能用)"""
import json, os
items = json.load(open('items.json'))
titles = {s['id']: s['title'] for s in json.load(open('/Users/derek.ni/nca-gacha-objects/data.json'))}
out = [dict(id=i['id'], name=i['name'], song=titles.get(i['song'], i['song']), type=i['type'], done=os.path.exists(f"out/{i['id']}.png")) for i in items]
open('data.js', 'w').write('window.ITEMS = ' + json.dumps(out, ensure_ascii=False) + ';\n')
print(sum(o['done'] for o in out), '/', len(out))
