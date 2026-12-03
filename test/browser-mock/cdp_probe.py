"""通过 CDP 在真 Chromium 里等 N 秒后读取页面状态。

用法：
  python3 cdp_probe.py <port> <wait_seconds> '<js expression>'
示例：
  python3 cdp_probe.py 19222 20 'JSON.stringify({v1:document.body.dataset.v1,v2:document.body.dataset.v2,clicked:document.body.dataset.clicked,status:document.querySelector("#cx-status")?.textContent})'
输出：一行 JSON（expression 的返回值）。
"""
import json, sys, time
import requests
import websocket

port = int(sys.argv[1])
wait_s = float(sys.argv[2])
expr = sys.argv[3]

deadline = time.time() + 15
pages = []
while time.time() < deadline:
    try:
        pages = [t for t in requests.get(f'http://127.0.0.1:{port}/json', timeout=2).json()
                 if t.get('type') == 'page' and t.get('webSocketDebuggerUrl')]
        if pages:
            break
    except Exception:
        time.sleep(0.5)

if not pages:
    print(json.dumps({'error': 'no page target'}))
    sys.exit(1)

ws = websocket.create_connection(pages[0]['webSocketDebuggerUrl'], timeout=10)
time.sleep(wait_s)
ws.send(json.dumps({'id': 1, 'method': 'Runtime.evaluate',
                    'params': {'expression': expr, 'returnByValue': True, 'awaitPromise': True}}))
while True:
    msg = json.loads(ws.recv())
    if msg.get('id') == 1:
        result = msg.get('result', {}).get('result', {}).get('value')
        print(json.dumps(result, ensure_ascii=False))
        break
ws.close()
