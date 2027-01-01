# Asaas de mentira, só para os testes: aceita a cobrança e diz que foi paga quando alguém chama /pagar
import http.server, json
pagas, n, valores = set(), [0], {}
class H(http.server.BaseHTTPRequestHandler):
    def r(s, j):
        b = json.dumps(j).encode(); s.send_response(200); s.send_header('Content-Type', 'application/json'); s.send_header('Content-Length', str(len(b))); s.end_headers(); s.wfile.write(b)
    def do_POST(s):
        corpo = s.rfile.read(int(s.headers.get('Content-Length') or 0))
        if s.path == '/customers':
            # aviso ligado custa uma taxa extra em cada PIX: o teste falha se voltar
            if json.loads(corpo).get('notificationDisabled') is not True: return s.send_error(400)
            return s.r({'id': 'cus_1'})
        if s.path.startswith('/pagar/'): pagas.add(s.path.split('/')[2]); return s.r({})
        n[0] += 1; valores[f'pay_{n[0]}'] = json.loads(corpo)['value']; s.r({'id': f'pay_{n[0]}', 'status': 'PENDING'})
    def do_GET(s):
        p = s.path.split('/')
        if s.path.endswith('pixQrCode'): return s.r({'payload': '000201PIX', 'encodedImage': 'YQ=='})
        s.r({'id': p[2], 'status': 'RECEIVED' if p[2] in pagas else 'PENDING', 'value': valores.get(p[2], 0)})
    def log_message(s, *a): pass
http.server.ThreadingHTTPServer(('0.0.0.0', 8099), H).serve_forever()
