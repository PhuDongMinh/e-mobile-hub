import { useState } from 'react';
import SoIcon from '../../components/operator/SoIcon.jsx';
import { Button, Card, Drawer, PageHeader, Table, Toast } from '../../components/operator/NetworkParts.jsx';
import { useSoStore } from '../../services/soStore.js';

// SO-07 (UC-21, proposed): every SO action recorded by soStore.act().
const MODULES = ['Redistribution', 'Incidents', 'Smart charging', 'Simulation', 'Hubs'];
const time = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

function toCsv(rows) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['id', 'time', 'actor', 'role', 'module', 'action', 'object', 'detail'];
  return [head.join(','), ...rows.map((r) => [r.id, r.at, r.actor, r.role, r.module, r.action, r.target, r.detail].map(esc).join(','))].join('\n');
}

export default function SO07AuditLogPage() {
  const audit = useSoStore((s) => s.audit);
  const [query, setQuery] = useState('');
  const [module, setModule] = useState('All');
  const [selected, setSelected] = useState(null);
  const [toast, setToast] = useState(null);
  const today = new Date().toDateString();
  const todays = audit.filter((e) => new Date(e.at).toDateString() === today);
  const q = query.trim().toLowerCase();
  const rows = todays.filter((e) => (module === 'All' || e.module === module) && (!q || `${e.target} ${e.actor} ${e.action} ${e.detail}`.toLowerCase().includes(q)));
  const count = (m) => todays.filter((e) => e.module === m).length;

  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `audit-log-${new Date().toISOString().slice(0, 10)}.csv` });
    a.click();
    URL.revokeObjectURL(url);
    setToast(`Exported ${rows.length} entries`);
    setTimeout(() => setToast(null), 2600);
  };

  return (
    <div className="flex flex-col gap-3">
      <PageHeader
        title="Audit log"
        meta="Every operator and system action, newest first · read-only"
        actions={
          <Button onClick={exportCsv} disabled={!rows.length}>
            Export CSV
          </Button>
        }
      />
      {/* CHANGED: flex-wrap prevents filter bar from overflowing horizontally on 1280px screens */}
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex h-8 w-full max-w-[260px] items-center gap-2 rounded-so-md border border-so-border-strong bg-white px-2.5">
          <SoIcon name="search" className="text-so-text-muted" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Object ID, person or text" className="min-w-0 flex-1 text-[13px] outline-none placeholder:text-so-text-muted" />
        </label>
        {['All', ...MODULES].map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setModule(m)}
            className={`flex items-start gap-1.5 rounded-full px-3 py-[5px] whitespace-nowrap ${module === m ? 'bg-so-inverse text-white' : 'border border-so-border-strong bg-white'}`}
          >
            <span className="text-[13px] leading-5 font-medium">{m}</span>
            <span className={`text-xs ${module === m ? '' : 'text-so-text-muted'}`}>{m === 'All' ? todays.length : count(m)}</span>
          </button>
        ))}
        <span className="flex-1" />
        <span className="flex items-center gap-1.5 rounded-so-md border border-so-border-strong bg-white py-1.5 pr-2 pl-2.5 text-[13px]">
          Today · {new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
        </span>
      </div>
      <Card className="overflow-hidden">
        <Table
          rowHeight="h-12"
          rows={rows}
          rowKey={(e) => e.id}
          onRowClick={setSelected}
          empty={todays.length ? 'No entry matches these filters.' : 'Nothing recorded today yet — actions on the SO screens appear here.'}
          columns={[
            { key: 't', label: 'Time', width: 'w-16', render: (e) => <span className="font-display font-semibold">{time(e.at)}</span> },
            {
              key: 'who',
              label: 'Who',
              width: 'w-[200px]',
              render: (e) => (
                <span className="flex flex-col">
                  <span className="text-[13px] leading-5">{e.actor}</span>
                  <span className="text-xs text-so-text-muted">{e.role}</span>
                </span>
              ),
            },
            { key: 'mod', label: 'Module', width: 'w-[130px]', render: (e) => <span className="text-so-text-secondary">{e.module}</span> },
            {
              key: 'what',
              label: 'What happened',
              render: (e) => (
                <span className="truncate">
                  {e.action}
                  {e.detail ? <span className="text-so-text-secondary"> · {e.detail}</span> : null}
                </span>
              ),
            },
            { key: 'obj', label: 'Object', width: 'w-[120px]', render: (e) => <span className="rounded-so-sm bg-so-subtle px-2 py-0.5 text-xs">{e.target}</span> },
            { key: 'via', label: 'Via', width: 'w-[110px]', render: () => <span className="text-xs text-so-text-muted">SO console</span> },
          ]}
        />
      </Card>
      {selected && (
        <Drawer
          title={`${selected.action}`}
          subtitle={`${selected.id} · ${new Date(selected.at).toLocaleString('en-GB')}`}
          onClose={() => setSelected(null)}
          footer={
            <>
              <Button
                variant="ghost"
                className="mr-auto"
                onClick={() => {
                  navigator.clipboard?.writeText(`${selected.id} ${selected.action} ${selected.target}`);
                  setToast('Entry copied');
                  setTimeout(() => setToast(null), 2000);
                }}
              >
                Copy entry
              </Button>
              <Button onClick={() => setSelected(null)}>Close</Button>
            </>
          }
        >
          <div className="overflow-hidden rounded-so-md border border-so-border">
            {[
              ['Who', `${selected.actor} · ${selected.role}`],
              ['Module', selected.module],
              ['Object', selected.target],
              ['Detail', selected.detail || '—'],
              ['Via', 'SO console'],
            ].map(([k, v], i) => (
              <div key={k} className={`flex gap-3 px-3 py-2 ${i ? 'border-t border-so-border' : ''}`}>
                <span className="w-20 shrink-0 text-xs text-so-text-secondary">{k}</span>
                <span className="text-[13px]">{v}</span>
              </div>
            ))}
          </div>
          <p className="text-xs text-so-text-muted">Audit entries can’t be edited or deleted.</p>
        </Drawer>
      )}
      {toast && <Toast>{toast}</Toast>}
    </div>
  );
}
