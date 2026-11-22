import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validRunId } from '../src/audit/evidence.ts';
import { record, str, type Row } from '../src/audit/invariants.ts';
import { buildReport } from '../src/audit/report.ts';

async function optional(path: string): Promise<string> {
  try { return await readFile(path, 'utf8'); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw error;
  }
}
function json(text: string): unknown {
  try { return JSON.parse(text); } catch { return null; }
}
function cell(value: unknown): string {
  return String(value ?? 'N/A').replace(/[\r\n]/g, ' ').replace(/[<>&|`]/g, (match) => '&#' + match.charCodeAt(0) + ';');
}

async function main(): Promise<void> {
  const [runId, ...extra] = process.argv.slice(2);
  if (!runId || !validRunId(runId) || extra.length) {
    console.error('Usage: npm run students:report -- <SIM_RUN_ID>');
    process.exitCode = 2;
    return;
  }
  const out = fileURLToPath(new URL('../output/', import.meta.url));
  await mkdir(out, { recursive: true });
  const file = (suffix: string) => join(out, runId + '.' + suffix);
  const [lines, metrics, beforeDb, afterDb] = await Promise.all(
    ['events.jsonl', 'metrics.json', 'before.db.json', 'after.db.json'].map(async (suffix) => optional(file(suffix))));
  const events: Row[] = [];
  let malformedLines = 0;
  for (const line of (lines ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const value = record(json(line));
    if (!str(value.event) || !str(value.runId)) { malformedLines += 1; continue; }
    events.push(value);
  }
  const report = buildReport(runId, { events, malformedLines, metrics: record(json(metrics ?? '')),
    beforeDb: json(beforeDb ?? ''), afterDb: json(afterDb ?? '') });
  const notes = report.gaps.map((gap) => '- ' + cell(gap));
  const scale = record(report.metrics.scale).levels;
  const linesOut = [
    '# Student simulator audit for ' + runId,
    '',
    '**' + report.status + '**',
    '',
    report.scope,
    '',
    '| Kết quả lần chạy | Giá trị |',
    '| --- | --- |',
    '| VU dự kiến / bắt đầu / kết thúc | ' + [report.run.planned, report.run.started, report.run.finished].map(cell).join(' / ') + ' |',
    '| HTTP requests | ' + cell(report.metrics.httpRequests) + ' |',
    '| Hiệu năng / HTTP RPS | ' + report.metrics.performance.status + ' / ' + cell(report.metrics.httpRps) + ' |',
    '| Iteration bắt đầu / kết thúc / bị ngắt / dropped | ' +
      [report.metrics.iterationStarts, report.metrics.iterationFinishes, report.metrics.incomplete, report.metrics.droppedIterations].map(cell).join(' / ') + ' |',
    '| Native iterations hoàn tất / ngắt (kể cả đang nghỉ) | ' +
      [report.metrics.nativeIterations, report.metrics.interruptedIterations].map(cell).join(' / ') + ' |',
    '| Tỷ lệ hành trình completed / tổng kết quả hành trình | ' + cell(record(report.metrics.journeys).completionRate) + ' |',
    '| VU quan sát (max) / VU cấp phát (max) | ' +
      [record(report.metrics.observedVUs).max, record(report.metrics.allocatedVUs).max].map(cell).join(' / ') + ' |',
    '| HTTP p95 (ms) | ' + cell(record(report.metrics.httpLatencyMs)['p(95)']) + ' |',
    '| HTTP p50 / p99 (ms) | ' + [record(report.metrics.httpLatencyMs).med, record(report.metrics.httpLatencyMs)['p(99)']].map(cell).join(' / ') + ' |',
    '| Commit / môi trường | ' + cell(report.run.gitCommit) + ' / ' + cell(report.run.environment) + ' |',
    '| Mốc tải đạt cuối / vượt ngưỡng đầu tiên | ' +
      [record(report.metrics.scale).lastPassedLevel, record(report.metrics.scale).firstFailedLevel].map(cell).join(' / ') + ' |',
    '| Lượt bị ngắt / thao tác chưa rõ / phiên cần đối chiếu | ' +
      [report.interruptedJourneys.length, report.unresolved.length, report.pending.length].join(' / ') + ' |',
    '| Bản ghi hoạt động mới ở cuối lượt chạy | ' + report.newActive.length + ' |',
    ...(Array.isArray(scale) ? [
      '', '| Mốc VU mục tiêu | HTTP khi giữ tải | p95 ms | HTTP / technical failure rate | Trạng thái HTTP/API |',
      '| --- | --- | --- | --- | --- |',
      ...scale.map((value) => {
        const step = record(value);
        return '| ' + [step.targetVUs, step.httpRequests, record(step.httpLatencyMs)['p(95)'],
          cell(step.httpFailureRate) + ' / ' + cell(step.technicalFailureRate), step.status].map(cell).join(' | ') + ' |';
      }),
    ] : []),
    '',
    '| Hành vi | Kết quả từ API | Đã xác minh / Kết thúc / Gián đoạn |',
    '| --- | --- | --- |',
    ...report.workflows.map((row) => '| ' + row.action + ' | ' + row.status + ' | ' +
      [row.verified, row.finished, row.interrupted].join(' / ') + ' |'),
    '', '| Loại xe | Hành vi | Kết quả |', '| --- | --- | --- |',
    ...Object.entries(record(report.metrics.byVehicleCategory)).flatMap(([category, actions]) =>
      Object.entries(record(actions)).map(([action, results]) => '| ' + [category, action,
        JSON.stringify(results)].map(cell).join(' | ') + ' |')),
    '',
    '| API operation | Requests | p50 / p95 / p99 (ms) |',
    '| --- | --- | --- |',
    ...Object.entries(record(report.metrics.operations)).map(([name, value]) => {
      const row = record(value);
      const latency = record(row.latencyMs);
      return '| ' + cell(name) + ' | ' + cell(row.requests) + ' | ' + [latency.med, latency['p(95)'], latency['p(99)']].map(cell).join(' / ') + ' |';
    }),
    '',
    '| Kiểm tra | Kết quả | Bằng chứng |',
    '| --- | --- | --- |',
    ...report.rules.map((rule) => '| ' + [rule.id, rule.status, rule.basis].map(cell).join(' | ') + ' |'),
    '',
    ...notes,
    '',
    ...report.rules.flatMap((rule) => rule.findings.map((item) =>
      '- ' + cell(item.code) + ' · ' + cell(item.ids.join(', ')) + (item.detail ? ' · ' + cell(item.detail) : ''))),
    ...report.failures.map((item) => '- ' + [item.accountId, item.action, item.stage, item.reason,
      item.reservationId ?? item.bookingCode ?? item.tripId].map(cell).join(' · ')),
    '',
    'Xem file JSON cùng tên để đối chiếu các ID, snapshot từng tài khoản và kết quả thresholds.',
    '',
  ];
  await writeFile(file('report.json'), JSON.stringify(report, null, 2) + '\n');
  await writeFile(file('report.md'), linesOut.join('\n'));
  console.log(runId + ' ' + report.status + ' → ' + file('report.md'));
  process.exitCode = report.status === 'PASS' ? 0 : report.status === 'FAIL' ? 1 : 2;
}

void main().catch(() => {
  console.error('Cannot generate the audit report. Check that the output directory exists and is writable.');
  process.exitCode = 2;
});
