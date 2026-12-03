import http.server, socketserver, urllib.parse, os
PORT=int(os.environ.get("PORT", "19090"))
os.chdir(os.path.dirname(os.path.abspath(__file__)))
class H(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        u=urllib.parse.urlparse(self.path)
        if u.path=='/mycourse/studentstudy':
            self.send_response(200); self.send_header('Content-Type','text/html; charset=utf-8'); self.end_headers()
            self.wfile.write(TOP.encode())
        elif u.path=='/mooc2-ans/mycourse/studentcourse':
            self.send_response(200); self.send_header('Content-Type','text/html; charset=utf-8'); self.end_headers()
            self.wfile.write(LIST.encode())
        elif u.path=='/mycourse/studentstudy-x':
            self.send_response(200); self.send_header('Content-Type','text/html; charset=utf-8'); self.end_headers()
            self.wfile.write(VIDEO_ONLY.encode())
        elif u.path=='/mycourse/studentstudy-frame':
            self.send_response(200); self.send_header('Content-Type','text/html; charset=utf-8'); self.end_headers()
            self.wfile.write(IFRAME_TOP.encode())
        elif u.path=='/mycourse/studentstudy-multi':
            self.send_response(200); self.send_header('Content-Type','text/html; charset=utf-8'); self.end_headers()
            self.wfile.write(TOP_MULTI.encode())
        elif u.path=='/slow.png':
            import time; time.sleep(20)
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
TOP_MULTI='''<!doctype html><html><head><meta charset="utf-8"><title>MULTI</title></head><body>
<div class="chapter_item" chapterid="111"><span class="ans-job-icon-clear"></span><a href="#">第一章 1</a></div>
<div class="chapter_item" chapterid="222"><span class="ans-job-icon-clear"></span><a id="next" href="#" onclick="document.body.setAttribute('data-clicked','1');return false">第二章 1</a></div>
<video id="v1" src="/test.webm" autoplay muted playsinline></video>
<video id="v2" src="/test.webm" preload="none" muted playsinline></video>
<img src="/slow.png" style="display:none">
<script>
const v1=document.getElementById('v1'), v2=document.getElementById('v2');
v1.addEventListener('ended',()=>document.body.setAttribute('data-v1','1'));
v2.addEventListener('playing',()=>document.body.setAttribute('data-v2','1'));
</script>
</body></html>'''
FRAME='''<!doctype html><html><head><meta charset="utf-8"><title>FRAME</title></head><body>
<video id="v" src="/test.webm" autoplay muted playsinline></video>
<script>
const v=document.getElementById('v');
v.addEventListener('loadedmetadata',()=>{v.muted=true;v.playbackRate=2;v.play().catch(()=>{});});
</script></body></html>'''
IFRAME_TOP='''<!doctype html><html><head><meta charset="utf-8"><title>IFRAME_TOP</title></head><body>
<video id="v" src="/test.webm" autoplay muted playsinline></video>
<iframe width="760" height="420" src="http://mooc2-ans.chaoxing.com:{PORT}/mooc2-ans/mycourse/studentcourse?courseId=1&clazzid=2"></iframe>
<script>const v=document.getElementById('v');v.addEventListener('loadedmetadata',()=>{v.muted=true;v.playbackRate=2;v.play().catch(()=>{});});</script>
</body></html>'''

LIST='''<!doctype html><html><head><meta charset="utf-8"><title>LIST</title></head><body>
<div class="chapter_item" chapterid="111"><a href="#">第一章 1（已完成）</a></div>
<div class="chapter_item" chapterid="222"><span class="ans-job-icon-clear"></span><a id="next" href="#" onclick="document.body.setAttribute('data-clicked','1');return false">第二章 1</a></div>
<a id="go" href="http://mooc1.chaoxing.com:{PORT}/mycourse/studentstudy-x?courseId=1&clazzid=2&chapterId=111">进入视频</a>
</body></html>'''
VIDEO_ONLY='''<!doctype html><html><head><meta charset="utf-8"><title>VIDEO</title></head><body>
<video id="v" src="/test.webm" autoplay muted playsinline></video>
<script>const v=document.getElementById('v');v.addEventListener('loadedmetadata',()=>{v.muted=true;v.playbackRate=2;v.play().catch(()=>{});});</script>
</body></html>'''

TOP=TOP.replace('{PORT}',str(PORT))
FRAME=FRAME.replace('{PORT}',str(PORT))
TOP_MULTI=TOP_MULTI.replace('{PORT}',str(PORT))
IFRAME_TOP=IFRAME_TOP.replace('{PORT}',str(PORT))
LIST=LIST.replace('{PORT}',str(PORT))
socketserver.ThreadingTCPServer.allow_reuse_address=True
socketserver.ThreadingTCPServer.daemon_threads=True
with socketserver.ThreadingTCPServer(('127.0.0.1',PORT),H) as s: s.serve_forever()
