// Small DOM helpers: h() builds elements, icon() makes a lucide icon by its kebab-case name,
// prose() turns an agent's reply (paragraphs, lists, **bold**) into elements without any HTML.
import {
  ArrowLeft, ArrowRight, Bandage, BrainCircuit, CodeXml, Coins, Hourglass, Server, BookOpen, Camera, CircleStop, CircleX, ExternalLink, FileText, Images, Bot, Box, Boxes, ChartColumn, ChartNetwork, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronsDownUp, ChevronsUpDown, CircleAlert, CircleCheck,
  Clock, Cloud, CornerDownLeft, Cpu, createElement, Factory, FlaskConical, GitCompareArrows, Gauge, Hammer, History,
  Info, KeyRound, Layers, LayoutGrid, Lightbulb, ListChecks, Lock, LoaderCircle, Maximize2, MessageCircleQuestionMark, Minimize2, MessageSquareReply, Moon, Pause, Power, ScanText, Users, PencilLine, PencilRuler, Play, Plus,
  RefreshCcw, RotateCcw, RotateCw, Route, Ruler, Scale, ScanEye, ScrollText, Send, Settings2, ShieldCheck, Sparkles, Timer, Trash2, TriangleAlert,
  Undo2, User, Wallet, Workflow, Wrench, X, Zap, Package, Waypoints, Minus, Folder, EyeOff,
  Activity, ArrowUpRight, Crosshair, Equal, Target, TrendingDown, TrendingUp,
} from 'lucide';

const ICONS = {
  ArrowLeft, ArrowRight, Bandage, BrainCircuit, CodeXml, Coins, Hourglass, Server, BookOpen, Camera, CircleStop, CircleX, ExternalLink, FileText, Images, Bot, Box, Boxes, ChartColumn, ChartNetwork, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronsDownUp, ChevronsUpDown, CircleAlert, CircleCheck,
  Clock, Cloud, CornerDownLeft, Cpu, Factory, FlaskConical, GitCompareArrows, Gauge, Hammer, History, Info, KeyRound,
  Layers, LayoutGrid, Lightbulb, ListChecks, Lock, LoaderCircle, Maximize2, MessageCircleQuestionMark, Minimize2, MessageSquareReply, Moon, Pause, Power, ScanText, Users, PencilLine, PencilRuler, Play, Plus, RefreshCcw,
  RotateCcw, RotateCw, Route, Ruler, Scale, ScanEye, ScrollText, Send, Settings2, ShieldCheck, Sparkles, Timer, Trash2, TriangleAlert, Undo2,
  User, Wallet, Workflow, Wrench, X, Zap, Package, Waypoints, Minus, Folder, EyeOff,
  Activity, ArrowUpRight, Crosshair, Equal, Target, TrendingDown, TrendingUp,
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

/** **bold** inside one line of text, as text nodes and <strong>. */
function inline(text) {
  return String(text).split(/(\*\*[^*]+\*\*)/).filter(Boolean)
    .map((part) => (/^\*\*[^*]+\*\*$/.test(part) ? h('strong', {}, part.slice(2, -2)) : part));
}

/** An agent's reply as paragraphs and lists (numbered "1." or "-" items). */
export function prose(text) {
  const blocks = String(text ?? '').trim().split(/\n\s*\n/);
  return blocks.map((block) => {
    const lines = block.split('\n').map((line) => line.trim()).filter(Boolean);
    const items = lines.map((line) => /^(\d+[.)]|[-*•])\s+(.*)$/.exec(line));
    if (items.length && items.every(Boolean)) {
      const numbered = /^\d/.test(lines[0]);
      return h(numbered ? 'ol' : 'ul', { class: 'ag-prose-list' }, items.map((m) => h('li', {}, inline(m[2]))));
    }
    return h('p', {}, lines.flatMap((line, i) => (i ? [h('br'), ...inline(line)] : inline(line))));
  });
}
