import http.server, socketserver, urllib.parse, os
PORT=int(os.environ.get("PORT", "19090"))
class H(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        u=urllib.parse.urlparse(self.path)
        if u.path=='/mycourse/studentstudy':
            self.send_response(200); self.send_header('Content-Type','text/html; charset=utf-8'); self.end_headers()
            self.wfile.write(TOP.encode())
        elif u.path=='/slow.png':
            import time; time.sleep(9)
            self.send_response(200); self.send_header('Content-Type','image/png'); self.end_headers()
            self.wfile.write(b'\x89PNG\r\n\x1a\n')
        elif u.path=='/ananas/modules/video/index.html':
            self.send_response(200); self.send_header('Content-Type','text/html; charset=utf-8'); self.end_headers()
            self.wfile.write(FRAME.encode())
        else:
            super().do_GET()
    def log_message(self,*a): pass
TOP='''<!doctype html><html><head><meta charset="utf-8"><title>TOP</title></head><body>
<div class="chapter_item" chapterid="111"><span class="ans-job-icon-clear"></span><a href="#">第一章 1</a></div>
<div class="chapter_item" chapterid="222"><span class="ans-job-icon-clear"></span><a id="next" href="#" onclick="document.body.setAttribute('data-clicked','1');return false">第二章 1</a></div>
<iframe width="640" height="360" src="http://mooc2-ans.chaoxing.com:{PORT}/ananas/modules/video/index.html"></iframe>
<img src="/slow.png" style="display:none">
<script>

</script>
</body></html>'''
FRAME='''<!doctype html><html><head><meta charset="utf-8"><title>FRAME</title></head><body>
<video id="v" src="/test.mp4" autoplay muted playsinline></video>
<script>
const v=document.getElementById('v');
v.addEventListener('loadedmetadata',()=>{v.muted=true;v.playbackRate=2;v.play().catch(()=>{});});
</script></body></html>'''
TOP=TOP.replace('{PORT}',str(PORT))
FRAME=FRAME.replace('{PORT}',str(PORT))
socketserver.TCPServer.allow_reuse_address=True
with socketserver.TCPServer(('127.0.0.1',PORT),H) as s: s.serve_forever()
