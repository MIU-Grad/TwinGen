// Small DOM helpers: h() builds elements, icon() makes a lucide icon by its kebab-case name.
import {
  ArrowLeft, ArrowRight, Bandage, Bot, Box, Boxes, ChartColumn, ChartNetwork, Check, ChevronDown, CircleAlert, CircleCheck,
  Clock, Cloud, CornerDownLeft, Cpu, createElement, Factory, FlaskConical, GitCompareArrows, Gauge, Hammer, History,
  Info, KeyRound, Layers, LayoutGrid, Lightbulb, ListChecks, Lock, Maximize2, MessageCircleQuestionMark, Minimize2, MessageSquareReply, Moon, Power, ScanText, Users, PencilLine, PencilRuler, Play, Plus,
  RefreshCcw, RotateCcw, RotateCw, Ruler, Scale, ScanEye, ScrollText, Send, Settings2, ShieldCheck, Sparkles, Timer, TriangleAlert,
  Undo2, User, Wallet, Workflow, Wrench, X, Zap,
} from 'lucide';

const ICONS = {
  ArrowLeft, ArrowRight, Bandage, Bot, Box, Boxes, ChartColumn, ChartNetwork, Check, ChevronDown, CircleAlert, CircleCheck,
  Clock, Cloud, CornerDownLeft, Cpu, Factory, FlaskConical, GitCompareArrows, Gauge, Hammer, History, Info, KeyRound,
  Layers, LayoutGrid, Lightbulb, ListChecks, Lock, Maximize2, MessageCircleQuestionMark, Minimize2, MessageSquareReply, Moon, Power, ScanText, Users, PencilLine, PencilRuler, Play, Plus, RefreshCcw,
  RotateCcw, RotateCw, Ruler, Scale, ScanEye, ScrollText, Send, Settings2, ShieldCheck, Sparkles, Timer, TriangleAlert, Undo2,
  User, Wallet, Workflow, Wrench, X, Zap,
};

const pascal = (name) => name.replace(/(^|-)([a-z0-9])/g, (_, __, c) => c.toUpperCase());

export function icon(name, size = 16) {
  const node = ICONS[pascal(name)] ?? Info;
  const el = createElement(node);
  el.setAttribute('width', size);
  el.setAttribute('height', size);
  el.setAttribute('stroke-width', '1.75');
  el.setAttribute('aria-hidden', 'true');
  el.classList.add('ag-icon');
  return el;
}

/** h('div', { class: 'x', onclick }, child, 'text', [more]) */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') for (const [prop, val] of Object.entries(v)) prop.startsWith('--') ? el.style.setProperty(prop, String(val)) : (el.style[prop] = val);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

/** Replaces <i data-icon="name"> placeholders in static markup. */
export function hydrateIcons(root = document) {
  for (const el of root.querySelectorAll('i[data-icon]')) el.replaceWith(icon(el.dataset.icon));
}

let toastTimer = 0;
export function toast(text, kind = 'ok') {
  const el = document.querySelector('[data-toast]');
  if (!el) return;
  el.replaceChildren(icon(kind === 'ok' ? 'circle-check' : 'circle-alert'), h('span', {}, text));
  el.dataset.kind = kind;
  el.hidden = false;
  el.classList.remove('is-out');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.add('is-out');
    setTimeout(() => { el.hidden = true; }, 220);
  }, 2400);
}

/** A composed empty or error state. */
export function notice({ iconName = 'info', title, body, action }) {
  return h('div', { class: 'ag-notice' }, h('span', { class: 'ag-notice-icon' }, icon(iconName, 20)), h('div', {}, h('strong', {}, title), body && h('p', {}, body), action));
}
