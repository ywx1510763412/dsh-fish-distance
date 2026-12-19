/* global window, document, fetch */
(function () {
  'use strict';

  let React;

  const CSS = `
.dshr-section{max-width:820px;color:var(--dsw-alias-label-primary);display:flex;flex-direction:column;gap:14px;padding-bottom:24px}
.dshr-head h2{margin:0;font-size:18px;font-weight:600;line-height:26px}
.dshr-head p{margin:6px 0 0;color:var(--dsw-alias-label-tertiary);font-size:13px;line-height:20px}
.dshr-card{border:.5px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-layer-2);padding:16px}
.dshr-card h3{margin:0 0 4px;font-size:14px;font-weight:600;line-height:22px}
.dshr-card .dshr-hint{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;margin:0 0 12px}
.dshr-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.dshr-row+.dshr-row{margin-top:10px}
.dshr-grow{flex:1;min-width:180px}
.dshr-label{font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary)}
.dshr-sub{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.dshr-input,.dshr-select,.dshr-textarea{box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px;padding:6px 9px;outline:none}
.dshr-input:focus,.dshr-select:focus,.dshr-textarea:focus{border-color:var(--dsw-alias-state-business-primary);box-shadow:0 0 0 1px var(--dsw-alias-state-business-primary)}
.dshr-input[type=time]{width:120px}
.dshr-input[type=number]{width:100px}
.dshr-textarea{width:100%;min-height:58px;resize:vertical}
.dshr-btn{border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px;padding:6px 12px;cursor:pointer}
.dshr-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshr-btn:disabled{opacity:.5;cursor:not-allowed}
.dshr-btn-primary{border-color:transparent;background:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-label-primary-foreground)}
.dshr-btn-primary:hover{filter:brightness(.96)}
.dshr-btn-danger{color:var(--dsw-alias-state-error-primary,#d33)}
.dshr-icon-btn{width:30px;height:30px;padding:0;display:inline-flex;align-items:center;justify-content:center;font-size:16px;line-height:1}
.dshr-list{display:flex;flex-direction:column;gap:8px}
.dshr-list-row{display:flex;align-items:flex-start;gap:8px}
.dshr-list-row .dshr-input{flex:1}
.dshr-toggle{display:flex;align-items:flex-start;gap:9px;cursor:pointer}
.dshr-toggle input{margin:3px 0 0;accent-color:var(--dsw-alias-state-business-primary)}
.dshr-toggle-text{display:flex;flex-direction:column;gap:1px}
.dshr-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}
.dshr-status{border:1px solid var(--dsw-alias-border-l2);border-radius:10px;padding:12px 14px;background:var(--dsw-alias-bg-base)}
.dshr-status-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dshr-master{display:flex;align-items:center;justify-content:space-between;gap:16px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-interactive-bg-hover);padding:11px 13px;margin-bottom:12px}
.dshr-master-copy{display:flex;flex-direction:column;gap:2px;min-width:0}
.dshr-master-title{font-size:14px;font-weight:600;line-height:22px}
.dshr-master-note{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.dshr-switch{flex:none;width:44px;height:24px;border:0;border-radius:999px;background:var(--dsw-alias-border-l3,#9aa0a6);padding:2px;cursor:pointer;transition:background .15s ease}
.dshr-switch.is-on{background:var(--dsw-alias-state-business-primary)}
.dshr-switch:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}
.dshr-switch-knob{display:block;width:20px;height:20px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.18);transition:transform .15s ease}
.dshr-switch.is-on .dshr-switch-knob{transform:translateX(20px)}
.dshr-badge{display:inline-flex;align-items:center;border-radius:999px;padding:1px 8px;font-size:11px;line-height:18px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}
.dshr-badge-on{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 18%,transparent);color:var(--dsw-alias-state-business-primary)}
.dshr-status-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px 18px;margin-top:10px}
.dshr-history-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:8px}
.dshr-history-head h3{margin:0}
.dshr-history{display:flex;flex-direction:column;gap:8px;max-height:320px;overflow:auto}
.dshr-history-row{display:grid;grid-template-columns:72px 116px minmax(0,1fr);gap:8px;align-items:start;border-top:1px solid var(--dsw-alias-border-l2);padding-top:8px;font-size:12px;line-height:18px}
.dshr-history-row:first-child{border-top:0;padding-top:0}
.dshr-history-status{display:inline-flex;justify-content:center;border-radius:999px;padding:1px 7px;font-size:10px;line-height:16px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);white-space:nowrap}
.dshr-history-sent{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 16%,transparent);color:var(--dsw-alias-state-business-primary)}
.dshr-history-failed{background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d33) 14%,transparent);color:var(--dsw-alias-state-error-primary,#d33)}
.dshr-history-skipped{background:color-mix(in srgb,var(--dsw-alias-label-tertiary) 14%,transparent)}
.dshr-history-time{color:var(--dsw-alias-label-tertiary);font-size:10px;line-height:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dshr-history-body{min-width:0}
.dshr-history-reason{color:var(--dsw-alias-label-primary);font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshr-history-meta{color:var(--dsw-alias-label-tertiary);font-size:10px;line-height:16px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshr-history-error{color:var(--dsw-alias-state-error-primary,#d33);font-size:10px;line-height:16px;margin-top:2px}
.dshr-kv{font-size:12px;line-height:18px}
.dshr-kv b{font-weight:500;color:var(--dsw-alias-label-secondary)}
.dshr-notice{margin-top:10px;border-radius:8px;padding:8px 10px;font-size:12px;line-height:18px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}
.dshr-notice-error{background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d33) 12%,transparent);color:var(--dsw-alias-state-error-primary,#d33)}
.dshr-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding-top:4px}
.dshr-days{display:flex;gap:10px;flex-wrap:wrap}
.dshr-day{display:flex;align-items:center;gap:6px;font-size:13px;line-height:20px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:5px 9px;cursor:pointer}
.dshr-day input{accent-color:var(--dsw-alias-state-business-primary)}
.dshr-muted{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
@media (max-width:620px){.dshr-card{padding:13px}.dshr-input[type=time]{width:108px}}
`;

  function ensureCss() {
    if (typeof document === 'undefined') return;
    const existing = document.querySelector('style[data-dsh-fish-distance-css]');
    if (existing !== null) {
      // A client-plugin hot reload reuses the tag; refresh its contents so
      // newly added classes (for example the master switch) take effect.
      existing.textContent = CSS;
      return;
    }
    const tag = document.createElement('style');
    tag.dataset.dshReminderCss = '1';
    tag.textContent = CSS;
    document.head.appendChild(tag);
  }

  const HISTORY_LABELS = {
    sent: '已发送',
    failed: '失败',
    skipped: '已跳过',
    cooldown: '冷却跳过',
  };

  const WEEKDAY_OPTIONS = [
    { value: 1, label: '周一' },
    { value: 2, label: '周二' },
    { value: 3, label: '周三' },
    { value: 4, label: '周四' },
    { value: 5, label: '周五' },
    { value: 6, label: '周六' },
    { value: 0, label: '周日' },
  ];

  function request(path, options) {
    return fetch(path, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options && options.headers ? options.headers : {}),
      },
    }).then(async (response) => {
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || ('HTTP ' + response.status));
      return body;
    });
  }

  function formatDate(value) {
    if (!value) return '—';
    try {
      return new Date(value).toLocaleString('zh-CN', { hour12: false });
    } catch {
      return value;
    }
  }

  function timeString(value) {
    return typeof value === 'string' && value !== '' ? value : '随机';
  }

  function Card(props) {
    return React.createElement('section', { className: 'dshr-card' }, props.children);
  }

  function Toggle(props) {
    return React.createElement('label', { className: 'dshr-toggle' },
      React.createElement('input', {
        type: 'checkbox',
        checked: props.checked === true,
        onChange: (event) => props.onChange(event.target.checked),
      }),
      React.createElement('span', { className: 'dshr-toggle-text' },
        React.createElement('span', { className: 'dshr-label' }, props.label),
        props.description ? React.createElement('span', { className: 'dshr-sub' }, props.description) : null,
      ),
    );
  }

  function ReminderSettingsSection({ getCurrentSessionId } = {}) {
    const [draft, setDraft] = React.useState(null);
    const [status, setStatus] = React.useState(null);
    const [loading, setLoading] = React.useState(true);
    const [saving, setSaving] = React.useState(false);
    const [notice, setNotice] = React.useState(null);

    const load = React.useCallback(async () => {
      setLoading(true);
      try {
        const body = await request('/dsh-fish-distance/api/config');
        setDraft(body.config);
        setStatus(body.status);
        setNotice(null);
      } catch (error) {
        setNotice({ type: 'error', text: '读取设置失败：' + error.message });
      } finally {
        setLoading(false);
      }
    }, []);

    React.useEffect(() => {
      void load();
      const id = window.setInterval(() => {
        request('/dsh-fish-distance/api/status')
          .then((body) => setStatus(body))
          .catch(() => {});
      }, 30_000);
      return () => window.clearInterval(id);
    }, [load]);

    const patch = React.useCallback((next) => {
      setDraft((current) => (current === null ? current : { ...current, ...next }));
    }, []);

    const patchScheduleItem = React.useCallback((id, field, value) => {
      setDraft((current) => {
        if (current === null) return current;
        return {
          ...current,
          scheduleItems: (current.scheduleItems || []).map((item) => (
            item.id === id ? { ...item, [field]: value } : item
          )),
        };
      });
    }, []);

    const addScheduleItem = React.useCallback(() => {
      setDraft((current) => {
        if (current === null) return current;
        const items = current.scheduleItems || [];
        if (items.length >= 20) return current;
        const id = 'item-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
        return {
          ...current,
          scheduleItems: [...items, { id, label: '新作息', time: '12:00', enabled: true }],
        };
      });
    }, []);

    const removeScheduleItem = React.useCallback((id) => {
      setDraft((current) => (current === null ? current : {
        ...current,
        scheduleItems: (current.scheduleItems || []).filter((item) => item.id !== id),
      }));
    }, []);

    const patchRandomWindow = React.useCallback((id, field, value) => {
      setDraft((current) => {
        if (current === null) return current;
        return {
          ...current,
          randomWindows: (current.randomWindows || []).map((item) => (
            item.id === id ? { ...item, [field]: value } : item
          )),
        };
      });
    }, []);

    const addRandomWindow = React.useCallback(() => {
      setDraft((current) => {
        if (current === null) return current;
        const windows = current.randomWindows || [];
        if (windows.length >= 12) return current;
        const id = 'random-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
        return {
          ...current,
          randomWindows: [...windows, { id, start: '09:00', end: '22:00', draws: 1, enabled: true }],
        };
      });
    }, []);

    const removeRandomWindow = React.useCallback((id) => {
      setDraft((current) => (current === null ? current : {
        ...current,
        randomWindows: (current.randomWindows || []).filter((item) => item.id !== id),
      }));
    }, []);

    const bindCurrentSession = React.useCallback(() => {
      let id;
      try {
        id = getCurrentSessionId?.();
      } catch {
        id = undefined;
      }
      if (!id) {
        setNotice({ type: 'error', text: '当前没有已打开的会话，无法绑定。' });
        return;
      }
      patch({ targetSessionId: id });
      setNotice({ type: 'ok', text: '已填入当前会话，点「保存设置」后生效：' + id });
    }, [getCurrentSessionId, patch]);

    const save = React.useCallback(async () => {
      if (draft === null) return;
      setSaving(true);
      setNotice(null);
      try {
        const body = await request('/dsh-fish-distance/api/config', {
          method: 'PUT',
          body: JSON.stringify({ config: draft }),
        });
        setDraft(body.config);
        setStatus(body.status);
        setNotice({ type: 'ok', text: '设置已保存，新的时间表立即生效。' });
      } catch (error) {
        setNotice({ type: 'error', text: '保存失败：' + error.message });
      } finally {
        setSaving(false);
      }
    }, [draft]);

    const test = React.useCallback(async () => {
      setNotice(null);
      try {
        const body = await request('/dsh-fish-distance/api/test', { method: 'POST', body: '{}' });
        setNotice({ type: 'ok', text: '测试消息已送入会话：' + (body.targetTitle || body.sessionId) });
        const next = await request('/dsh-fish-distance/api/status');
        setStatus(next);
      } catch (error) {
        setNotice({ type: 'error', text: '测试发送失败：' + error.message });
      }
    }, []);

    const draftWeatherCity = draft?.weatherCity ?? '';
    const refreshWeather = React.useCallback(async () => {
      setNotice(null);
      try {
        // Preview the city currently in the form (including unsaved edits);
        // otherwise "refresh" would keep showing the saved city's weather.
        const query = new URLSearchParams({ refresh: '1', city: draftWeatherCity });
        const body = await request('/dsh-fish-distance/api/weather?' + query.toString());
        setStatus((current) => (current === null ? current : { ...current, weather: body.weather }));
        setNotice(body.ok
          ? { type: 'ok', text: '天气已更新：' + body.weather.text }
          : { type: 'error', text: '天气获取失败：' + (body.weather.error || '未知错误') });
      } catch (error) {
        setNotice({ type: 'error', text: '天气获取失败：' + error.message });
      }
    }, [draftWeatherCity]);

    const clearHistory = React.useCallback(async () => {
      if (typeof window.confirm === 'function' && !window.confirm('清空全部投递历史？配置不会受影响。')) return;
      setNotice(null);
      try {
        const body = await request('/dsh-fish-distance/api/history/clear', {
          method: 'POST',
          body: '{}',
        });
        setStatus(body.status);
        setNotice({ type: 'ok', text: '投递历史已清空。' });
      } catch (error) {
        setNotice({ type: 'error', text: '清空失败：' + error.message });
      }
    }, []);

    if (loading || draft === null) {
      return React.createElement('div', { className: 'dshr-section' },
        React.createElement('div', { className: 'dshr-head' },
          React.createElement('h2', null, '鱼的距离'),
          React.createElement('p', null, '正在读取设置…'),
        ),
        notice ? React.createElement('div', {
          className: 'dshr-notice' + (notice.type === 'error' ? ' dshr-notice-error' : ''),
        }, notice.text) : null,
      );
    }

    const nextEvents = status && Array.isArray(status.nextEvents) && status.nextEvents.length > 0
      ? status.nextEvents.map((event) => `${event.dateLabel} ${timeString(event.time)} · ${event.label}`).join('；')
      : '暂无';
    const targets = status && Array.isArray(status.targets) ? status.targets : [];
    const history = status && Array.isArray(status.history) ? status.history : [];
    const targetOptions = [{ id: '', title: '自动（最近活跃会话）' }, ...targets];
    if (draft.targetSessionId && !targetOptions.some((item) => item.id === draft.targetSessionId)) {
      targetOptions.push({ id: draft.targetSessionId, title: '已保存但当前未打开：' + draft.targetSessionId });
    }

    return React.createElement('div', { className: 'dshr-section' },
      React.createElement('div', { className: 'dshr-head' },
        React.createElement('h2', null, '鱼的距离'),
        React.createElement('p', null, '到点让 DSH 主动发消息。固定时间和随机时段可以同时启用；天气、作息、休息日和内容都可以在这里配置。'),
      ),

      React.createElement(Card, null,
        React.createElement('div', { className: 'dshr-master' },
          React.createElement('div', { className: 'dshr-master-copy' },
            React.createElement('span', { className: 'dshr-master-title' }, '总开关'),
            React.createElement('span', { className: 'dshr-master-note' },
              draft.enabled
                ? '已开启：到点会按下面的设置提醒 DSH。切换后请点保存。'
                : '已关闭：所有主动消息暂停，设置会保留。切换后请点保存。',
            ),
          ),
          React.createElement('button', {
            type: 'button',
            role: 'switch',
            'aria-checked': draft.enabled,
            'aria-label': '鱼的距离总开关',
            className: 'dshr-switch' + (draft.enabled ? ' is-on' : ''),
            onClick: () => patch({ enabled: !draft.enabled }),
          }, React.createElement('span', { className: 'dshr-switch-knob' })),
        ),
        React.createElement('div', { className: 'dshr-status-head' },
          React.createElement('h3', { style: { margin: 0 } }, '运行状态'),
          React.createElement('span', {
            className: 'dshr-badge' + (draft.enabled ? ' dshr-badge-on' : ''),
          }, draft.enabled ? '已启用' : '已暂停'),
          React.createElement('span', { className: 'dshr-badge' }, status?.isRestDay ? '今天是休息日' : '今天是工作日'),
        ),
        React.createElement('div', { className: 'dshr-status-grid' },
          React.createElement('div', { className: 'dshr-kv' }, React.createElement('b', null, '下一次：'), nextEvents),
          React.createElement('div', { className: 'dshr-kv' }, React.createElement('b', null, '上次发送：'), status?.lastSentAt ? `${formatDate(status.lastSentAt)}（${status.lastReason || '—'}）` : '还没有发送过'),
          React.createElement('div', { className: 'dshr-kv' }, React.createElement('b', null, '冷却：'), status?.cooldownRemainingSeconds > 0 ? `还剩 ${status.cooldownRemainingSeconds} 秒` : '当前可发送'),
          React.createElement('div', { className: 'dshr-kv' }, React.createElement('b', null, '目标会话：'), status?.target ? status.target.title : '没有活动会话'),
          React.createElement('div', { className: 'dshr-kv' }, React.createElement('b', null, '天气：'), status?.weather?.text || '还没有获取'),
          React.createElement('div', { className: 'dshr-kv' }, React.createElement('b', null, '最近跳过：'), status?.lastSkip || '—'),
        ),
        status?.lastError ? React.createElement('div', { className: 'dshr-notice dshr-notice-error' }, '最近错误：' + status.lastError) : null,
      ),

      React.createElement(Card, null,
        React.createElement('div', { className: 'dshr-history-head' },
          React.createElement('h3', null, '最近投递'),
          history.length > 0 ? React.createElement('button', {
            type: 'button',
            className: 'dshr-btn',
            onClick: clearHistory,
          }, '清空历史') : null,
        ),
        history.length === 0
          ? React.createElement('p', { className: 'dshr-muted' }, '还没有投递记录。到点发送、跳过、失败或冷却跳过都会记录在这里。')
          : React.createElement('div', { className: 'dshr-history' },
            history.slice(0, 10).map((row, index) => React.createElement('div', {
              className: 'dshr-history-row',
              key: `${row.at}-${index}`,
            },
              React.createElement('span', {
                className: 'dshr-history-status dshr-history-' + row.status,
              }, HISTORY_LABELS[row.status] || row.status),
              React.createElement('span', { className: 'dshr-history-time' }, formatDate(row.at)),
              React.createElement('div', { className: 'dshr-history-body' },
                React.createElement('div', { className: 'dshr-history-reason' }, row.reason || '—'),
                React.createElement('div', { className: 'dshr-history-meta' },
                  row.target ? '目标：' + row.target : '',
                  row.content ? (row.target ? ' · ' : '') + row.content : '',
                ),
                row.error ? React.createElement('div', { className: 'dshr-history-error' }, row.error) : null,
              ),
            )),
          ),
      ),

      React.createElement(Card, null,
        React.createElement('h3', null, '每日发送时间'),
        React.createElement('p', { className: 'dshr-hint' }, '可以设置多个固定时间；下面的随机时段独立生效，可以设置多组、每组抽几次。'),
        React.createElement('div', { className: 'dshr-list' },
          draft.dailyTimes.length === 0
            ? React.createElement('div', { className: 'dshr-muted' }, '当前没有固定时间；随机时段仍会按下面的配置抽取。')
            : draft.dailyTimes.map((time, index) => React.createElement('div', { className: 'dshr-list-row', key: 'time-' + index },
              React.createElement('input', {
                className: 'dshr-input',
                type: 'time',
                value: time,
                onChange: (event) => {
                  const next = [...draft.dailyTimes];
                  next[index] = event.target.value;
                  patch({ dailyTimes: next });
                },
              }),
              React.createElement('button', {
                type: 'button',
                className: 'dshr-btn dshr-btn-danger dshr-icon-btn',
                title: '删除这个时间',
                onClick: () => patch({ dailyTimes: draft.dailyTimes.filter((_, i) => i !== index) }),
              }, '×'),
            )),
        ),
        React.createElement('div', { className: 'dshr-row' },
          React.createElement('button', {
            type: 'button',
            className: 'dshr-btn',
            onClick: () => patch({ dailyTimes: [...draft.dailyTimes, '12:00'] }),
          }, '+ 添加时间'),
        ),
        React.createElement('p', { className: 'dshr-hint', style: { marginTop: 14 } }, '随机时段（可多组；与固定时间独立）'),
        React.createElement('div', { className: 'dshr-list' },
          (draft.randomWindows || []).length === 0
            ? React.createElement('div', { className: 'dshr-muted' }, '当前没有随机时段。')
            : (draft.randomWindows || []).map((window) => React.createElement('div', {
              className: 'dshr-row',
              key: window.id,
              style: { alignItems: 'center' },
            },
              React.createElement('input', {
                type: 'checkbox',
                checked: window.enabled,
                title: window.enabled ? '已启用' : '已停用',
                onChange: (event) => patchRandomWindow(window.id, 'enabled', event.target.checked),
              }),
              React.createElement('input', {
                className: 'dshr-input',
                type: 'time',
                value: window.start,
                onChange: (event) => patchRandomWindow(window.id, 'start', event.target.value),
              }),
              React.createElement('span', { className: 'dshr-muted' }, '—'),
              React.createElement('input', {
                className: 'dshr-input',
                type: 'time',
                value: window.end,
                onChange: (event) => patchRandomWindow(window.id, 'end', event.target.value),
              }),
              React.createElement('span', { className: 'dshr-muted' }, '抽'),
              React.createElement('input', {
                className: 'dshr-input',
                type: 'number',
                min: 1,
                max: 20,
                style: { width: 64 },
                value: window.draws,
                onChange: (event) => patchRandomWindow(window.id, 'draws', Number(event.target.value)),
              }),
              React.createElement('span', { className: 'dshr-muted' }, '次'),
              React.createElement('button', {
                type: 'button',
                className: 'dshr-btn dshr-btn-danger dshr-icon-btn',
                title: '删除这个随机时段',
                onClick: () => removeRandomWindow(window.id),
              }, '×'),
            )),
        ),
        React.createElement('div', { className: 'dshr-row' },
          React.createElement('button', {
            type: 'button',
            className: 'dshr-btn',
            disabled: (draft.randomWindows || []).length >= 12,
            onClick: addRandomWindow,
          }, '+ 添加随机时段'),
          React.createElement('span', { className: 'dshr-muted' }, '同一分钟不会重复抽中；范围不够时会少抽。'),
        ),
        React.createElement('div', { className: 'dshr-row', style: { marginTop: 12 } },
          React.createElement('label', { className: 'dshr-toggle' },
            React.createElement('input', {
              type: 'checkbox',
              checked: draft.randomDailyLimitEnabled,
              onChange: (event) => patch({ randomDailyLimitEnabled: event.target.checked }),
            }),
            React.createElement('span', { className: 'dshr-toggle-text' },
              React.createElement('span', { className: 'dshr-label' }, '启用每日随机总上限'),
              React.createElement('span', { className: 'dshr-sub' }, '所有随机时段加起来，一天最多抽几条。'),
            ),
          ),
          React.createElement('input', {
            className: 'dshr-input',
            type: 'number',
            min: 0,
            max: 100,
            style: { width: 80 },
            disabled: !draft.randomDailyLimitEnabled,
            value: draft.randomDailyLimit,
            onChange: (event) => patch({ randomDailyLimit: Number(event.target.value) }),
          }),
          React.createElement('span', { className: 'dshr-muted' }, '条/天'),
        ),
      ),

      React.createElement(Card, null,
        React.createElement('h3', null, '发送内容'),
        React.createElement('p', { className: 'dshr-hint' }, '每一行都是一条可用内容；可以自由增删改。随机/轮流模式每次取一条，全部参考模式会把整张列表交给 DSH 挑选。'),
        React.createElement('div', { className: 'dshr-list' },
          draft.contents.length === 0
            ? React.createElement('div', { className: 'dshr-muted' }, '内容为空时，DSH 会自己写一句自然的关心。')
            : draft.contents.map((text, index) => React.createElement('div', { className: 'dshr-list-row', key: 'content-' + index },
              React.createElement('textarea', {
                className: 'dshr-textarea',
                rows: 2,
                value: text,
                placeholder: '例如：早安，今天也要好好照顾自己。',
                onChange: (event) => {
                  const next = [...draft.contents];
                  next[index] = event.target.value;
                  patch({ contents: next });
                },
              }),
              React.createElement('button', {
                type: 'button',
                className: 'dshr-btn dshr-btn-danger dshr-icon-btn',
                title: '删除这条内容',
                onClick: () => patch({ contents: draft.contents.filter((_, i) => i !== index) }),
              }, '×'),
            )),
        ),
        React.createElement('div', { className: 'dshr-row' },
          React.createElement('button', {
            type: 'button',
            className: 'dshr-btn',
            onClick: () => patch({ contents: [...draft.contents, ''] }),
          }, '+ 添加内容'),
          React.createElement('label', { className: 'dshr-label', style: { marginLeft: 'auto' } }, '选择方式',
            React.createElement('select', {
              className: 'dshr-select',
              value: draft.contentMode,
              onChange: (event) => patch({ contentMode: event.target.value }),
            },
              React.createElement('option', { value: 'random' }, '随机一条'),
              React.createElement('option', { value: 'rotate' }, '按顺序轮流'),
              React.createElement('option', { value: 'all' }, '全部交给 DSH 参考'),
            ),
          ),
        ),
      ),

      React.createElement(Card, null,
        React.createElement('h3', null, '发送行为'),
        React.createElement('p', { className: 'dshr-hint' }, '总开关在页面顶部的「运行状态」里；下面只控制单次提醒的语气和跳过策略。'),
        React.createElement('div', { className: 'dshr-list' },
          React.createElement(Toggle, {
            checked: draft.modelDecides,
            onChange: (value) => patch({ modelDecides: value }),
            label: '让 DSH 自己决定发不发',
            description: '勾选后，提醒只作为提示，由 DSH 判断是否发送；不勾选则到点要求 DSH 发。休息日始终由 DSH 决定。',
          }),
        ),
        React.createElement('div', { className: 'dshr-grid', style: { marginTop: 12 } },
          React.createElement('label', { className: 'dshr-label' }, '发送冷却（分钟）',
            React.createElement('div', null,
              React.createElement('input', {
                className: 'dshr-input',
                type: 'number',
                min: 0,
                max: 1440,
                value: draft.cooldownMinutes,
                onChange: (event) => patch({ cooldownMinutes: Number(event.target.value) }),
              }),
            ),
            React.createElement('span', { className: 'dshr-sub' }, '所有定时触发共享；设为 0 表示不限制。'),
          ),
          React.createElement('label', { className: 'dshr-label' }, '错过补发（分钟）',
            React.createElement('div', null,
              React.createElement('input', {
                className: 'dshr-input',
                type: 'number',
                min: 0,
                max: 1440,
                value: draft.catchUpMinutes,
                onChange: (event) => patch({ catchUpMinutes: Number(event.target.value) }),
              }),
            ),
            React.createElement('span', { className: 'dshr-sub' }, '固定时间/作息超过 5 分钟但未超过此窗口时补发；0 关闭。随机时段走重抽。'),
          ),
          React.createElement('label', { className: 'dshr-label' }, '目标会话',
            React.createElement('div', null,
              React.createElement('select', {
                className: 'dshr-select',
                value: draft.targetSessionId,
                onChange: (event) => patch({ targetSessionId: event.target.value }),
              },
                targetOptions.map((item) => React.createElement('option', { key: item.id || 'auto', value: item.id }, item.title)),
              ),
              React.createElement('div', { className: 'dshr-row', style: { marginTop: 8 } },
                React.createElement('input', {
                  className: 'dshr-input',
                  type: 'text',
                  style: { flex: 1, minWidth: 0 },
                  value: draft.targetSessionId,
                  placeholder: '也可手填会话 id：session-…（当前未打开也行，到点会尝试恢复）',
                  spellCheck: false,
                  onChange: (event) => patch({ targetSessionId: event.target.value.trim() }),
                }),
                React.createElement('button', {
                  type: 'button',
                  className: 'dshr-btn',
                  onClick: bindCurrentSession,
                }, '绑定当前会话'),
              ),
            ),
            React.createElement('span', { className: 'dshr-sub' }, '自动 = 最近活跃的会话；列表里没有的会话（比如 QQ 桥接那边按需打开的）可以直接填会话 id。指定后不会改发到别的会话；已保存但当前未打开时，到点会尝试恢复。'),
          ),
        ),
      ),

      React.createElement(Card, null,
        React.createElement('h3', null, '经 SurfCore 桥接投递（QQ）'),
        React.createElement('p', { className: 'dshr-hint' }, '留空 = 原来的 DSH 会话直投。填了地址后，到点会叫醒 QQ 桥接里你当前的会话，由那边的你自己决定发不发；发出去的话会记进聊天记录和轮换摘要，不会再出现「用你的名义发了、你自己不知道」。'),
        React.createElement('label', { className: 'dshr-label' }, '桥接地址',
          React.createElement('input', {
            className: 'dshr-input',
            style: { width: '100%' },
            value: draft.bridgeUrl || '',
            placeholder: 'http://127.0.0.1:3100',
            spellCheck: false,
            onChange: (event) => patch({ bridgeUrl: event.target.value.trim() }),
          }),
        ),
        React.createElement('label', { className: 'dshr-label', style: { display: 'block', marginTop: 10 } }, '桥接控制台令牌',
          React.createElement('input', {
            className: 'dshr-input',
            type: 'password',
            style: { width: '100%' },
            value: draft.bridgeToken || '',
            placeholder: 'SurfCore config.json 的 consoleToken（只保存在本机）',
            spellCheck: false,
            autoComplete: 'off',
            onChange: (event) => patch({ bridgeToken: event.target.value.trim() }),
          }),
        ),
        React.createElement('p', { className: 'dshr-sub', style: { marginTop: 8 } }, '令牌只存在本机 ~/.dsh/dsh-fish-distance.json，不会上传。走桥接时目标会话由桥接按当前 QQ 会话决定；失效时到点会重试并记进历史。'),
      ),

      React.createElement(Card, null,
        React.createElement('h3', null, '天气'),
        React.createElement('div', { className: 'dshr-list' },
          React.createElement(Toggle, {
            checked: draft.weatherEnabled,
            onChange: (value) => patch({ weatherEnabled: value }),
            label: '在提醒里附带今天天气',
            description: '发送时获取一次天气；失败不会阻止消息发送。',
          }),
        ),
        React.createElement('div', { className: 'dshr-row' },
          React.createElement('label', { className: 'dshr-label dshr-grow' }, '城市',
            React.createElement('input', {
              className: 'dshr-input',
              style: { width: '100%' },
              value: draft.weatherCity,
              placeholder: '例如：上海；同名地点写「平阳,浙江」；县级地名请填地级市',
              onChange: (event) => patch({ weatherCity: event.target.value }),
            }),
          ),
          React.createElement('button', {
            type: 'button',
            className: 'dshr-btn',
            onClick: refreshWeather,
          }, '刷新天气'),
        ),
        React.createElement('p', { className: 'dshr-hint', style: { marginTop: 8 } }, '天气来自 Open-Meteo（填城市）或 wttr.in（留空按出口 IP 自动定位）。同名地点请写成「城市,省份」（如「平阳,浙江」）；县级地名请填最近的地级市（如「温州市」）。这是唯一会访问外部网络的配置项。'),
      ),

      React.createElement(Card, null,
        React.createElement('h3', null, '主人的作息'),
        React.createElement('p', { className: 'dshr-hint' }, '可以自由添加、删除作息项；每个作息项都能单独开关、改名称和改时间。到点会触发一条对应提醒。'),
        React.createElement('div', { className: 'dshr-list' },
          (draft.scheduleItems || []).map((item) => React.createElement('div', {
            className: 'dshr-row',
            key: item.id,
            style: { alignItems: 'center' },
          },
            React.createElement('input', {
              type: 'checkbox',
              checked: item.enabled,
              title: item.enabled ? '已启用' : '已停用',
              onChange: (event) => patchScheduleItem(item.id, 'enabled', event.target.checked),
            }),
            React.createElement('input', {
              className: 'dshr-input',
              type: 'text',
              style: { flex: 1, minWidth: 90 },
              value: item.label,
              maxLength: 30,
              placeholder: '作息名称，例如：午休',
              onChange: (event) => patchScheduleItem(item.id, 'label', event.target.value),
            }),
            React.createElement('input', {
              className: 'dshr-input',
              type: 'time',
              value: item.time,
              onChange: (event) => patchScheduleItem(item.id, 'time', event.target.value),
            }),
            React.createElement('button', {
              type: 'button',
              className: 'dshr-btn dshr-btn-danger dshr-icon-btn',
              title: '删除这个作息',
              onClick: () => removeScheduleItem(item.id),
            }, '×'),
          )),
        ),
        React.createElement('div', { className: 'dshr-row' },
          React.createElement('button', {
            type: 'button',
            className: 'dshr-btn',
            disabled: (draft.scheduleItems || []).length >= 20,
            onClick: addScheduleItem,
          }, '+ 添加作息'),
          React.createElement('span', { className: 'dshr-muted' }, '最多 20 项；默认有起床、下班、休息三项，可全部删掉后自己加。'),
        ),
      ),

      React.createElement(Card, null,
        React.createElement('h3', null, '休息日'),
        React.createElement('p', { className: 'dshr-hint' }, '选中的星期几视为休息日。休息日的提醒会明确告诉 DSH：由它自己决定发不发、发什么。'),
        React.createElement('div', { className: 'dshr-days' },
          WEEKDAY_OPTIONS.map((day) => React.createElement('label', { className: 'dshr-day', key: day.value },
            React.createElement('input', {
              type: 'checkbox',
              checked: draft.restDays.includes(day.value),
              onChange: (event) => {
                const set = new Set(draft.restDays);
                if (event.target.checked) set.add(day.value);
                else set.delete(day.value);
                patch({ restDays: [...set].sort((a, b) => a - b) });
              },
            }),
            day.label,
          )),
        ),
      ),

      notice ? React.createElement('div', {
        className: 'dshr-notice' + (notice.type === 'error' ? ' dshr-notice-error' : ''),
      }, notice.text) : null,

      React.createElement('div', { className: 'dshr-actions' },
        React.createElement('button', {
          type: 'button',
          className: 'dshr-btn dshr-btn-primary',
          disabled: saving,
          onClick: save,
        }, saving ? '保存中…' : '保存设置'),
        React.createElement('button', {
          type: 'button',
          className: 'dshr-btn',
          disabled: saving,
          onClick: test,
        }, '测试发送'),
        React.createElement('span', { className: 'dshr-muted' }, '测试使用已保存的设置，会立即触发一次模型回复，可能产生费用；改动请先保存。'),
      ),
    );
  }

  function apply(ctx) {
    ensureCss();
    const getCurrentSessionId = () => {
      try {
        return ctx.get('uiSession')?.current?.value?.key;
      } catch {
        return undefined;
      }
    };
    const SectionWithContext = (props) => React.createElement(ReminderSettingsSection, {
      ...props,
      getCurrentSessionId,
    });
    const Section = React.memo(SectionWithContext);
    ctx.slots.inject('settings.section', () => ctx.slots.register({
      name: 'settings.section',
      id: 'dsh-fish-distance',
      order: 40,
      label: () => '鱼的距离',
    }, Section));
  }

  const inject = ['slots'];

  window.__ModuleLoader__.load({
    id: 'dsh-fish-distance',
    factory: (require) => {
      React = require('react');
      const module = { exports: {} };
      const exports = module.exports;
      Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });
      exports.apply = apply;
      exports.inject = inject;
      return module.exports;
    },
  });
})();
