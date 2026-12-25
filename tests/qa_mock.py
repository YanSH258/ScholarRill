from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer as HTTPServer
import json
class Handler(BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_POST(self):
  data=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
  if self.path=="/translate" and data.get("target")=="zh" and data.get("q"):
   self.send_response(200);self.send_header("Content-Type","application/json");self.end_headers();self.wfile.write(b'{"translatedText":"Libre test"}');return
  if data.get("model")!="qa-model":self.send_error(400);return
  content=data["messages"][-1]["content"]
  if isinstance(content,list):
   import base64,pymupdf
   part=content[0]
   if part["type"]=="file":
    if part["file"]["filename"]=="check.pdf":self.send_error(400);return
    assert base64.b64decode(part["file"]["file_data"].split(",")[1],validate=True)==self.server.fixture
   elif "局部截图" in part.get("text",""):
    assert len(content)==3 and content[1]["type"]=="image_url"
    image=pymupdf.Pixmap(base64.b64decode(content[1]["image_url"]["url"].split(",")[1],validate=True))
    assert 100<image.height<230 and image.pixel(100,80)[2]>200 and image.pixel(100,80)[0]<50
   else:
    assert "500 K" in part["text"] and content[1]["text"]=="PDF p.1"
    image=pymupdf.Pixmap(base64.b64decode(content[2]["image_url"]["url"].split(",")[1],validate=True))
    assert image.height>=1999 and image.pixel(500,850)[2]>200 and image.pixel(500,850)[0]<50
   content=content[-1]["text"]
  obj=json.loads(content)
  if data.get("stream") and "question" in obj:
   import time
   self.send_response(200);self.send_header("Content-Type","text/event-stream");self.end_headers()
   for part in ['{"answer":"500 K',' [[1]]","quotes":[{"page":1,"quote":"The sample was prepared at 500 K."}]}']:
    self.wfile.write(('data: '+json.dumps({"choices":[{"delta":{"content":part}}]})+'\r\n\r\n').encode());self.wfile.flush();time.sleep(2.2 if obj.get("question")=="background A" and part.endswith("500 K") else .35)
   self.wfile.write(b'data: [DONE]\r\n\r\n');return
  if "rounds" in obj:
   result=json.dumps({"stop":len(obj["rounds"])>1,"reason":"test evidence gap","queries":["mineral second"]})
  elif "papers" in obj:
   result=json.dumps({"items":[{"id":x["id"],"zh":"样品","score":9,"why":"相关","summary":"样品测试"} for x in obj["papers"]]})
  elif "cards" in obj:
   result=json.dumps({"sections":[{"heading":"证据归纳","text":"Synthetic shared finding","refs":[1,2]}]})
  elif "focus" in obj:
   result=json.dumps({"method":"bench","finding":"observed","limit":"sample","quote":obj["abstract"]})
  elif "topic" in obj:
   result=json.dumps({"queries":["mineral first","mineral initial"],"groups":[{"name":"材料","terms":["mineral"]}]})
  elif "pages" in obj:
   self.server.maps=getattr(self.server,"maps",0)+1
   if self.server.maps>1:
    import time
    time.sleep(.85)
   result=json.dumps({"findings":[{"topic":"方法","claim":"温度为 500 K" if self.server.maps==1 else "第二次 500 K","page":1,"quote":"The sample was prepared at 500 K."},{"topic":"主要结果","claim":"活性稳定","page":1,"quote":"stable activity"}]})
  elif "findings" in obj:result=json.dumps({"answer":"500 K [[1]]"})
  else:result="样品活性稳定"
  out=json.dumps({"choices":[{"message":{"content":result}}]}).encode()
  self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(out)));self.end_headers();self.wfile.write(out)
if __name__=="__main__":
 HTTPServer(("127.0.0.1",48123),Handler).serve_forever()
