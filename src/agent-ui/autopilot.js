// Autopilot: the crew works without you. Chosen in Meet the crew ("How the crew works") and kept
// in this browser. The page takes each next step itself, through the same actions as your
// buttons: it takes the Clarifier's suggested answers, confirms the brief, accepts the spec's
// changes and approves it, starts the build and the visual review. The server and its checks are
// unchanged, so autopilot can't approve a spec the checks refuse: it asks the Spec writer to fix
// the problems (twice at most), then pauses and hands back to you. It works while the page is
// open; when you come back, it picks up where the build is.
import { lastTurn, questionsOf } from './model.js';

const KEY = 'twingen.agent.approvals';
/** What autopilot sends the Spec writer when the checks find problems in its spec. */
export const FIX_REQUEST = 'Fix every problem the checks found, and change nothing else.';
const MAX_FIXES = 2;

export const approvalsMode = () => (localStorage.getItem(KEY) === 'auto' ? 'auto' : 'manual');
export const autopilotOn = () => approvalsMode() === 'auto';
export function setApprovalsMode(mode) {
  localStorage.setItem(KEY, mode === 'auto' ? 'auto' : 'manual');
}

// Stop in the footer holds autopilot too, until Resume: a stopped crew stays stopped.
const HOLD_KEY = 'twingen.agent.hold';
export const autopilotHeld = () => localStorage.getItem(HOLD_KEY) === '1';
export function setAutopilotHeld(held) {
  if (held) localStorage.setItem(HOLD_KEY, '1');
  else localStorage.removeItem(HOLD_KEY);
}

/**
 * The next thing autopilot does on this build: { key, label, action, arg } (key names the step, so
 * the same step is never sent twice), { pause } when it needs you, or null when there is nothing to
 * do (an agent is working, the build is done, or the station isn't described yet).
 */
export function autopilotNext(build) {
  const b = build;
  if (!b || b.busy || b.error) return null;
  const c = b.clarifier;
  if (!c?.log?.length) return null; // you describe the station: autopilot starts from there
  if (!c.done) {
    const last = lastTurn(c);
    const turn = `${b.id}:clarify:${c.log.length}`;
    if (last?.kind === 'summary') return { key: `${turn}:confirm`, label: 'Confirming the brief', action: 'confirm' };
    const open = questionsOf(c).filter((q) => !q.answered);
    if (open.length) return { key: `${turn}:defaults`, label: `Taking the suggested answer for ${open.length} question${open.length === 1 ? '' : 's'}`, action: 'takeDefaults', arg: open };
    return { key: `${turn}:go`, label: 'Asking the Clarifier to go on', action: 'say', arg: 'Use your suggested defaults for anything still open, and go on.' };
  }
  const s = b.spec;
  if (!s?.current) return null; // the Spec writer starts by itself once the brief is confirmed
  if (s.current.meta?.status !== 'approved') {
    const rev = `${b.id}:spec:${s.current.meta?.revision}:${s.thread?.length ?? 0}`;
    if (s.proposal) return { key: `${rev}:accept`, label: 'Accepting the Spec writer’s fix', action: 'specAccept' };
    if (s.approvable) return { key: `${rev}:approve`, label: 'Approving the spec', action: 'specApprove' };
    if ((s.problems ?? []).length) {
      const asked = (s.thread ?? []).filter((t) => t.request === FIX_REQUEST).length;
      if (s.runsOn === 'mock') return { pause: 'The saved spec doesn’t pass its checks for this brief, and a replayed Spec writer can’t fix it. Put every agent on the same saved run in Meet the crew, or review the documents yourself.' };
      if (asked >= MAX_FIXES) return { pause: `The checks still find problems in the spec after ${MAX_FIXES} fixes. Review the documents and ask for the change yourself.` };
      return { key: `${rev}:fix`, label: 'Asking the Spec writer to fix what the checks found', action: 'specChange', arg: FIX_REQUEST };
    }
    return null;
  }
  if (!b.build) return { key: `${b.id}:build`, label: 'Starting the build', action: 'buildStart' };
  if (b.build.status === 'running') return null;
  if (b.build.status === 'failed') return { pause: 'The build finished, but some code criteria fail. Read the report on the Build step.' };
  if (b.build.status === 'stopped') return { pause: 'The build was stopped.' };
  // Line builds already handle reviews per station and for the assembled line.
  if (b.build.kind === 'line') return null;
  if (b.build.status === 'passed' && !b.review) return { key: `${b.id}:review`, label: 'Starting the visual review', action: 'reviewStart' };
  return null;
}
