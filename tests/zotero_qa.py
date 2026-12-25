from pathlib import Path
import sys
explore="--explore" in sys.argv
import json, tempfile, zipfile, subprocess, pymupdf, time, threading
from qa_mock import HTTPServer,Handler
server=HTTPServer(("127.0.0.1",0),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
root=Path(tempfile.mkdtemp(prefix="ScholarRill-QA-")).resolve()
prof=root/"profile"; data=root/"data"; data.mkdir(); (prof/"extensions").mkdir(parents=True)
pdf=pymupdf.open();page=pdf.new_page()
page.insert_text((65,90),"ScholarRill Reader Test",fontsize=20)
page.insert_text((65,150),"The sample was prepared at 500 K.",fontsize=16)
page.insert_text((65,210),"The second experiment shows stable activity.",fontsize=16)
page.insert_text((65,260),"Figure 1. Blue rectangle")
page.draw_rect((90,300,400,430),fill=(0,0,1))
pdf.save(root/"sample.pdf")
server.fixture=(root/"sample.pdf").read_bytes()
prefs={"useDataDir":True,"dataDir":str(data),"httpServer.enabled":False,"automaticScraperUpdates":False,"firstRun":False,"sync.autoSync":False,"newVersion":False,"server.enabled":False}
(prof/"user.js").write_text("".join('user_pref("extensions.zotero.'+k+'", '+json.dumps(v)+');\n' for k,v in prefs.items()),encoding='utf8')
with (prof/"user.js").open("a") as f:f.write('user_pref("extensions.autoDisableScopes", 0);\n')
version=json.loads((Path(__file__).resolve().parents[1]/"src/manifest.json").read_text(encoding="utf8"))["version"]
src=Path(__file__).resolve().parents[1]/f"dist/ScholarRill-{version}.xpi"
with zipfile.ZipFile(src) as z,zipfile.ZipFile(prof/'extensions/leafread@local.research.xpi','w',zipfile.ZIP_DEFLATED) as out:
 for n in z.namelist():
  content=z.read(n)
  if n=="bootstrap.js":
   code=content.decode().replace('for (const win of Zotero.getMainWindows()) attach(win);','for (const win of Zotero.getMainWindows()) attach(win);\n  srTestHost();')
   code=code.replace('const rv=await fp.show();','const rv=fp.returnOK;Object.defineProperty(fp,"file",{value:'+json.dumps(str(root/"map.svg"))+'});')
   code=code.replace("const res=await fetch(u.href,{headers,signal:c.signal,", "const res=await srFixtureSearch(u.href,{headers,signal:c.signal,")
   assert "await srFixtureSearch(" in code
   code+="\n"+(Path(__file__).with_name("explore_qa.js") if explore else Path(__file__).with_suffix(".js")).read_text(encoding="utf8").replace("TESTDIR",json.dumps(str(root)))
   content=code.replace("127.0.0.1:48123",f"127.0.0.1:{server.server_port}").replace("127.0.0.1:48124",f"127.0.0.1:{server.server_port}").encode()
  out.writestr(n,content)
print(root,flush=True)
def launch():
 return subprocess.Popen([r"C:\Program Files\Zotero\zotero.exe","-no-remote","-profile",str(prof)],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,creationflags=subprocess.DETACHED_PROCESS)
def stop_proc(proc, timeout=25):
 try:
  proc.wait(timeout=timeout)
 except subprocess.TimeoutExpired:
  proc.kill()
  proc.wait(timeout=5)
 for _ in range(20):
  lock = prof / "parent.lock"
  if not lock.exists():
   break
  try:
   lock.unlink()
   break
  except OSError:
   time.sleep(0.25)

process=launch()
if explore:
 try:
  for step in ["first","restart"]:
   if step=="restart":process=launch()
   for _ in range(130):
    f=root/(step+".txt")
    if f.exists() and f.read_text(encoding="utf8").rstrip().endswith("done"):break
    time.sleep(.5)
   stop_proc(process)
   report=(root/(step+".txt")).read_text(encoding="utf8")
   print(report,flush=True)
   assert report.endswith("done") and "FAIL" not in report
 finally:
  server.shutdown()
 sys.exit()


try:
 report=root/"report.txt"
 for _ in range(120):
  time.sleep(.5)
  if report.exists() and report.read_text(encoding="utf8").rstrip().endswith("done"):break
 stop_proc(process)
 text=report.read_text(encoding="utf8") if report.exists() else ""
 print(text)
 assert text.rstrip().endswith("done") and "FAIL" not in text and text.count("PASS ")>=18

 process2=launch()
 restore=root/"restore.txt"
 for _ in range(90):
  if restore.exists() and restore.read_text(encoding="utf8").strip():break
  time.sleep(.5)
 stop_proc(process2)
 msg=restore.read_text(encoding="utf8")
 print(msg)
 assert msg.startswith("PASS")
finally:
 server.shutdown()
