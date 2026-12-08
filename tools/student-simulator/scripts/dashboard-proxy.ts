// Proxy cho k6 web dashboard: giữ vị trí cuộn khi dashboard cập nhật.
// UI dashboard nằm trong binary k6 (v2.4.0) nên không sửa trực tiếp được.
// Mỗi lần nhận dữ liệu, trang bị kéo lên vì hai lý do:
// 1. Mọi biểu đồ uPlot bị hủy rồi tạo lại. Lúc hủy (`.uplot` bị remove), khung
//    chứa co về 0, trình duyệt tính lại layout và kẹp vị trí cuộn.
// 2. Plugin tooltip có hook `setData: u => u.over.focus()`; focus() mặc định
//    cuộn phần tử vào tầm nhìn nên trang nhảy tới biểu đồ đó.
// Proxy chèn một đoạn script vá cả hai: giữ min-height của khung chứa bằng
// chiều cao biểu đồ trước khi gỡ, và cho focus() trên `.u-over` không cuộn.
import http from 'node:http';

const target = new URL(process.env.DASHBOARD_TARGET ?? 'http://127.0.0.1:5665');
const port = Number(process.env.DASHBOARD_PROXY_PORT ?? 5666);

const scrollFix = `<script>(() => {
  const focus = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function (options) {
    if (this.classList.contains('u-over')) options = { ...options, preventScroll: true };
    return focus.call(this, options);
  };
  const remove = Element.prototype.remove;
  Element.prototype.remove = function () {
    if (this.classList.contains('uplot') && this.parentElement) {
      this.parentElement.style.minHeight = this.offsetHeight + 'px';
    }
    return remove.call(this);
  };
})();</script>`;

http.createServer((req, res) => {
  const headers = { ...req.headers, host: target.host };
  delete headers['accept-encoding']; // cần HTML chưa nén để chèn script
  const upstream = http.request(
    { hostname: target.hostname, port: target.port, path: req.url, method: req.method, headers },
    (up) => {
      const type = String(up.headers['content-type'] ?? '');
      if (!type.includes('text/html')) {
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res); // gồm cả luồng SSE /events
        return;
      }
      const chunks: Buffer[] = [];
      up.on('data', (c: Buffer) => chunks.push(c));
      up.on('end', () => {
        const html = Buffer.concat(chunks).toString('utf8').replace('</head>', `${scrollFix}</head>`);
        const out = { ...up.headers };
        delete out['content-length'];
        res.writeHead(up.statusCode ?? 200, out);
        res.end(html);
      });
    },
  );
  upstream.on('error', (err) => {
    res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(`Không kết nối được k6 dashboard tại ${target.href}: ${err.message}\nHãy chạy k6 với K6_WEB_DASHBOARD=true trước.`);
  });
  req.pipe(upstream);
}).listen(port, '127.0.0.1', () => {
  console.log(`k6 dashboard (giữ vị trí cuộn): http://localhost:${port}  ->  ${target.href}`);
});
