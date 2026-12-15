// The crew console in the step footer, on every step: what the crew is doing right now, Stop (and
// Resume) and Start over. It uses only the agent server's existing routes:
//   Stop        POST /builds/:id/build/stop and /review/stop for whatever runs, and holds autopilot
//               (autopilot.js) so nothing new starts. The Clarifier's and the Spec writer's replies
//               can't be cut off midway: they finish (under a minute), then the crew waits.
//   Start over  stops what runs, DELETE /builds/:id for every build (the server refuses while an
//               agent is mid-reply, so it waits for that), clears what this browser remembers and
//               goes back to the Meet the crew overview. Station code the builder already wrote
//               into src/station/generated stays: it is part of the repo.
import { api, ApiUnavailable } from './api.js';
import { h, icon, toast } from './dom.js';
import { autopilotHeld, autopilotOn, setApprovalsMode, setAutopilotHeld } from './autopilot.js';

const LOCAL_KEYS = ['twingen.agent.build', 'twingen.agent.reach', 'twingen.agent.builtStation', 'twingen.agent.hold'];
const SESSION_KEYS = ['twingen.agent.crewStage'];
const POLL_MS = 3000;
/** Who is at work, by the role the server names on a busy build. */
const WHO = { clarifier: 'Clarifier', specWriter: 'Spec writer', builder: 'Builder', reviewer: 'Reviewer', fixer: 'Fixer' };
/** These run inside one agent call the server can't interrupt. */
const UNSTOPPABLE = new Set(['clarifier', 'specWriter']);

const announce = () => window.dispatchEvent(new Event('twingen:control'));
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** What runs right now across every build: { builds, running: [{ id, stage, who }], replying: [who] }. */
function survey(builds) {
  const running = [];
  const replying = [];
  for (const b of builds) {
    if (b.buildStatus === 'running') running.push({ id: b.id, stage: 'build', who: 'Builder' });
    if (b.reviewStatus === 'running') running.push({ id: b.id, stage: 'review', who: 'Reviewer' });
    if (b.busy && UNSTOPPABLE.has(b.busy.role)) replying.push(WHO[b.busy.role]);
  }
  return { builds, running, replying };
}

/**
 * The console, built once and moved into each repaint of the footer.
 * beforeReset() runs before any build is removed (the page stops following its build);
 * afterReset() runs once everything is cleared (the page goes to Meet the crew).
 */
export function crewConsole({ beforeReset = () => {}, afterReset = () => {} } = {}) {
  let now = { builds: [], running: [], replying: [], offline: false };
  let arming = 0; // Stop asks once more while a build runs: a stopped build starts over
  let stopping = false;

  const light = h('span', { class: 'ag-console-light', 'aria-hidden': 'true' });
  const label = h('strong', {}, 'Idle');
  const status = h('span', { class: 'ag-console-status', role: 'status', 'aria-live': 'polite' }, light, h('span', { class: 'ag-console-text' }, h('small', {}, 'Crew'), label));
  const stopBtn = h('button', { type: 'button', class: 'ag-console-btn is-stop', onclick: () => onStop() });
  const resetBtn = h('button', { type: 'button', class: 'ag-console-btn is-reset', onclick: () => openReset(), title: 'Remove every build and start again from Meet the crew' },
    icon('rotate-ccw', 15), h('span', {}, 'Start over'));
  const el = h('div', { class: 'ag-console', 'data-state': 'idle' }, status, h('span', { class: 'ag-console-sep', 'aria-hidden': 'true' }), stopBtn, resetBtn);

  function paint() {
    const held = autopilotOn() && autopilotHeld();
    const working = now.running.length + now.replying.length;
    const who = [...now.running.map((r) => r.who), ...now.replying];
    const state = now.offline ? 'offline' : stopping ? 'stopping' : working ? 'working' : held ? 'held' : 'idle';
    el.dataset.state = state;
    label.textContent = {
      offline: 'Server off',
      stopping: 'Stopping…',
      working: who.length > 1 ? `${who.length} at work` : `${who[0]} at work`,
      held: 'Paused',
      idle: 'Idle',
    }[state];
    status.title = state === 'working' ? `At work: ${who.join(', ')}` : state === 'held' ? 'Autopilot is paused: nothing new starts until you resume.' : '';

    const resume = held && !working;
    const armed = arming > Date.now();
    stopBtn.replaceChildren(icon(resume ? 'play' : 'pause', 15), h('span', {}, resume ? 'Resume' : armed ? 'Stop now?' : 'Stop'));
    stopBtn.classList.toggle('is-armed', armed);
    stopBtn.classList.toggle('is-resume', resume);
    // Something to stop: an agent at work, or autopilot that would start the next step.
    stopBtn.disabled = now.offline || stopping || (!working && !resume && !(autopilotOn() && !held));
    stopBtn.title = resume ? 'Let autopilot take the next step again'
      : now.running.length ? 'Stop the builder and the review now. A stopped build starts over when you run it again.'
        : now.replying.length ? 'Hold the crew: the reply in progress finishes, then nothing new starts'
          : autopilotOn() ? 'Pause autopilot: nothing new starts until you resume' : 'Nothing is running';
    resetBtn.disabled = now.offline;
  }

  let timer = 0;
  async function refresh() {
    clearTimeout(timer);
    try {
      const { builds } = await api('/builds');
      now = { ...survey(builds), offline: false };
    } catch (error) {
      now = { builds: [], running: [], replying: [], offline: error instanceof ApiUnavailable };
    }
    paint();
    timer = setTimeout(refresh, document.hidden ? POLL_MS * 5 : POLL_MS);
  }

  async function onStop() {
    if (autopilotOn() && autopilotHeld() && !now.running.length && !now.replying.length) {
      setAutopilotHeld(false);
      toast('Autopilot resumed');
      announce();
      return paint();
    }
    if (now.running.length && arming < Date.now()) {
      arming = Date.now() + 3500;
      paint();
      setTimeout(paint, 3600);
      return;
    }
    arming = 0;
    stopping = true;
    paint();
    if (autopilotOn()) setAutopilotHeld(true);
    const failed = [];
    await Promise.all(now.running.map((r) => api(`/builds/${encodeURIComponent(r.id)}/${r.stage}/stop`, { method: 'POST' }).catch(() => failed.push(r.who))));
    stopping = false;
    const replying = now.replying;
    if (failed.length) toast(`Couldn't stop the ${failed.join(' and ')}`, 'error');
    else if (replying.length) toast(`The ${replying[0]} finishes its reply (it can't be cut off), then the crew waits`);
    else if (now.running.length) toast('Stopped. Nothing new starts until you say so');
    else toast('Autopilot paused');
    announce();
    refresh();
  }

  // ---- Start over --------------------------------------------------------------------------

  function openReset() {
    const n = now.builds.length;
    const crewToo = h('input', { type: 'checkbox' });
    const line = h('p', { class: 'ag-reset-progress', role: 'status', 'aria-live': 'polite' });
    const cancel = h('button', { type: 'button', class: 'ag-btn is-ghost', onclick: () => dialog.close() }, 'Cancel');
    const go = h('button', { type: 'button', class: 'ag-btn is-danger', onclick: () => run() }, icon('trash-2', 16), 'Remove everything and start over');
    const item = (name, text) => h('li', {}, icon(name, 15), h('span', {}, text));
    const dialog = h('dialog', { class: 'ag-reset', 'aria-labelledby': 'ag-reset-title' },
      h('div', { class: 'ag-reset-head' },
        h('span', { class: 'ag-reset-mark' }, icon('rotate-ccw', 22)),
        h('div', {}, h('h2', { id: 'ag-reset-title' }, 'Start over from the beginning?'),
          h('p', {}, 'You go back to Meet the crew with a clean slate. This can\'t be undone.'))),
      h('div', { class: 'ag-reset-cols' },
        h('section', { class: 'is-gone' }, h('h3', {}, 'Removed'), h('ul', {},
          item('scroll-text', n === 0 ? 'No builds yet: nothing else to remove'
            : n === 1 ? 'The build on this machine: its brief, conversation, documents and build record'
              : `${n === 2 ? 'Both' : `All ${n}`} builds on this machine: their briefs, conversations, documents and build records`),
          item('wallet', 'Their cost, from the Spent total'),
          item('workflow', 'Where you are in the four steps'))),
        h('section', { class: 'is-kept' }, h('h3', {}, 'Kept'), h('ul', {},
          item('box', 'Station code the builder already wrote (src/station/generated): delete it there if you want it gone'),
          item('users', 'The crew\'s models and mock choices, unless you tick the box below')))),
      (now.running.length || now.replying.length) && h('p', { class: 'ag-reset-warn' }, icon('triangle-alert', 15),
        now.running.length ? `The ${now.running.map((r) => r.who).join(' and ')} ${now.running.length > 1 ? 'are' : 'is'} running: stopped first.` : '',
        now.replying.length ? ` The ${now.replying[0]} is mid-reply: this waits for it (under a minute).` : ''),
      h('label', { class: 'ag-reset-check' }, crewToo, h('span', {}, 'Also put the crew back on ', h('strong', {}, 'Balanced'), ', with manual approvals')),
      line,
      h('div', { class: 'ag-reset-actions' }, cancel, go));
    dialog.addEventListener('close', () => dialog.remove());
    dialog.addEventListener('cancel', (e) => { if (go.disabled) e.preventDefault(); });
    document.body.append(dialog);
    dialog.showModal();
    cancel.focus();

    async function run() {
      go.disabled = true;
      cancel.disabled = true;
      crewToo.disabled = true;
      dialog.classList.add('is-working');
      const say = (text) => line.replaceChildren(icon('loader-circle', 15), h('span', {}, text));
      try {
        beforeReset();
        setAutopilotHeld(true); // nothing starts while builds are removed
        const { builds } = await api('/builds');
        const { running } = survey(builds);
        if (running.length) {
          say(`Stopping the ${running.map((r) => r.who).join(' and ')}…`);
          await Promise.all(running.map((r) => api(`/builds/${encodeURIComponent(r.id)}/${r.stage}/stop`, { method: 'POST' }).catch(() => {})));
        }
        let done = 0;
        for (const b of builds) {
          say(`Removing build ${done + 1} of ${builds.length}…`);
          // The server refuses while an agent works on the build: a stopped builder takes a few
          // seconds to exit, a reply under a minute. Ask again until it is free.
          for (let tries = 0; ; tries += 1) {
            try {
              await api(`/builds/${encodeURIComponent(b.id)}`, { method: 'DELETE' });
              break;
            } catch (error) {
              if (error.status === 404) break;
              if (error.status !== 409 || tries >= 60) throw error;
              say(`Waiting for the ${WHO[b.busy?.role] ?? 'crew'} to finish on “${b.title || 'a build'}”…`);
              await wait(2000);
            }
          }
          done += 1;
        }
        if (crewToo.checked) {
          say('Putting the crew back on Balanced…');
          await api('/crew', { method: 'PUT', body: { preset: 'balanced' } });
          setApprovalsMode('manual');
        }
        for (const key of LOCAL_KEYS) localStorage.removeItem(key);
        for (const key of SESSION_KEYS) sessionStorage.removeItem(key);
        dialog.close();
        toast(done ? `Fresh start: ${done} build${done === 1 ? '' : 's'} removed` : 'Fresh start');
        announce();
        afterReset();
        refresh();
      } catch (error) {
        setAutopilotHeld(false);
        dialog.classList.remove('is-working');
        line.replaceChildren(icon('circle-alert', 15), h('span', {}, `Stopped partway: ${error.message}. What was removed stays removed; try again.`));
        line.classList.add('is-error');
        go.disabled = false;
        cancel.disabled = false;
        crewToo.disabled = false;
        refresh();
      }
    }
  }

  window.addEventListener('twingen:control', paint);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  refresh();
  return { el, refresh };
}
