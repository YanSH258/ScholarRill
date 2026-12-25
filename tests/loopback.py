"""Synthetic fixture endpoint for manual testing only. Does not log request text."""
from http.server import BaseHTTPRequestHandler, HTTPServer
import json

examples = [
 ('研究方法','合成矿物样本在 300 K 下测试。','We tested synthetic mineral samples at 300 K.'),
 ('主要结果','测得的密度为 3.12 g/cm³。','The measured density was 3.12 g/cm3.'),
 ('研究局限','仅测试了一个样本。','Only one sample was evaluated.')]
class Handler(BaseHTTPRequestHandler):
 def log_message(self,*args): pass
 def do_POST(self):
    if self.path!='/v1/chat/completions': return self.send_error(404)
    data=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
    if data['model']!='mock-paper':return self.send_error(404)
    prompt=data['messages'][-1]['content']
    result='OK'
    if '"pages"' in prompt:
        body=json.loads(prompt)
        rows=[dict(topic=t,claim=c,page=p['page'],quote=q) for p in body['pages']
              for t,c,q in examples if q in p['text'] and (not body['question'] or 'density' in q)]
        result=json.dumps(dict(findings=rows),ensure_ascii=False)
    output=json.dumps({'choices':[{'message':{'content':result}}]}).encode()
    self.send_response(200)
    self.send_header('Content-Type','application/json')
    self.send_header('Content-Length',str(len(output)))
    self.end_headers()
    self.wfile.write(output)

if __name__=='__main__':
 HTTPServer(('127.0.0.1',37429),Handler).serve_forever()
