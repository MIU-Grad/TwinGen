// A header picker: a button showing what is open, and a searchable menu of grouped choices.
// Machine mode uses it for models, Scene mode for scenes.
//
// groups() returns [{ title, items, empty }]; an item is
//   { id, name, type, tag?, variant?, keywords?, badge?: { text, title, muted }, remove?: { title, run } }.
// `tag` is a short code chip before the name (e.g. "ST2"); `variant` is a space-separated list of
// row styles ('line' for a production line, 'station' for a station listed under it, 'last' for
// the last station of a line). `keywords` are matched by the search but not shown.
// `empty` is shown when a group has nothing in it (without one, the empty group is left out).
// An item with `children` (items) is a folder: one row that opens and closes to show them. It opens
// by itself when it holds the open item, and while a search matches it or one of its children.
export class PickerMenu {
  constructor({ root, groups, onChoose, noun = 'item' }) {
    this.root = root;
    this.groups = groups;
    this.onChoose = onChoose;
    this.noun = noun;
    this.currentId = null;
    this.expanded = new Set(); // ids of the folders shown open

    this.button = root.querySelector('[data-picker-button]');
    this.currentName = root.querySelector('[data-picker-name]');
    this.currentType = root.querySelector('[data-picker-type]');
    this.menu = root.querySelector('[data-picker-menu]');
    this.search = root.querySelector('[data-picker-search]');
    this.list = root.querySelector('[data-picker-list]');

    this.button.addEventListener('click', () => (this.menu.hidden ? this.open() : this.close()));
    this.search.addEventListener('input', () => this.render());
    this.menu.addEventListener('keydown', (event) => this.handleKey(event));
    document.addEventListener('pointerdown', (event) => {
      if (!this.menu.hidden && !root.contains(event.target)) this.close();
    });
  }

  open() {
    this.menu.hidden = false;
    this.button.setAttribute('aria-expanded', 'true');
    this.search.value = '';
    // Each time the menu opens, only the folder holding the open item starts open.
    this.expanded = new Set(this.groups().flatMap(({ items }) => items)
      .filter((item) => item.children?.some((child) => child.id === this.currentId)).map((item) => item.id));
    this.render();
    this.search.focus();
  }

  close({ focusButton = false } = {}) {
    if (this.menu.hidden) return;
    this.menu.hidden = true;
    this.button.setAttribute('aria-expanded', 'false');
    if (focusButton) this.button.focus();
  }

  get isOpen() {
    return !this.menu.hidden;
  }

  // What the button shows. item: { id, name, type } or null while nothing is open yet.
  setCurrent(item) {
    this.currentId = item?.id ?? null;
    this.currentName.textContent = item?.name || 'Loading…';
    this.currentType.textContent = item?.type || '';
    this.button.title = item ? `${item.name}: choose another ${this.noun}` : `Choose a ${this.noun}`;
    if (this.isOpen) this.render();
  }

  setBusy(busy) {
    this.button.disabled = busy;
    this.root.classList.toggle('is-loading', busy);
  }

  render() {
    const query = this.search.value.trim().toLowerCase();
    const matches = (item) => !query || `${item.name} ${item.type || ''} ${item.tag || ''} ${item.keywords || ''}`.toLowerCase().includes(query);
    this.list.replaceChildren();
    let shown = 0;
    this.groups().forEach(({ title, items, empty }) => {
      // A folder stays when its own text or any of its children match; it then shows those children
      // (all of them when the folder itself matched).
      const visible = items.map((item) => {
        if (!item.children) return matches(item) ? item : null;
        const children = matches(item) ? item.children : item.children.filter(matches);
        return children.length ? { ...item, children } : null;
      }).filter(Boolean);
      if (!visible.length && (query || !empty)) return;
      const heading = document.createElement('p');
      heading.className = 'picker-group';
      heading.textContent = title;
      this.list.appendChild(heading);
      if (!visible.length) {
        this.list.appendChild(this.note(empty));
        return;
      }
      visible.forEach((item) => {
        if (!item.children) {
          this.list.appendChild(this.createItem(item));
          return;
        }
        const open = Boolean(query) || this.expanded.has(item.id);
        this.list.appendChild(this.createFolder(item, open));
        if (open) item.children.forEach((child) => this.list.appendChild(this.createItem(child)));
      });
      shown += visible.length;
    });
    if (!shown && query) this.list.appendChild(this.note(`Nothing matches "${this.search.value.trim()}".`));
  }

  note(text) {
    const note = document.createElement('p');
    note.className = 'picker-empty';
    note.textContent = text;
    return note;
  }

  // A folder row: a button that opens or closes it (its children follow it in the list when open).
  createFolder(item, open) {
    const row = document.createElement('div');
    row.className = 'picker-item picker-item--folder';
    const holdsCurrent = item.children.some((child) => child.id === this.currentId);
    row.classList.toggle('holds-current', holdsCurrent);
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'picker-item-choose';
    toggle.setAttribute('aria-expanded', String(open));
    toggle.dataset.folder = item.id;
    const chevron = document.createElement('span');
    chevron.className = 'picker-folder-chevron';
    chevron.setAttribute('aria-hidden', 'true');
    const name = document.createElement('strong');
    name.textContent = item.name;
    const type = document.createElement('small');
    type.textContent = item.type || '';
    const text = document.createElement('span');
    text.className = 'picker-item-text';
    text.append(name, type);
    toggle.append(chevron, text);
    if (item.badge) {
      const badge = document.createElement('span');
      badge.className = 'picker-item-badge';
      badge.textContent = item.badge.text;
      badge.title = item.badge.title || '';
      toggle.appendChild(badge);
    }
    toggle.addEventListener('click', () => {
      if (this.search.value.trim()) return; // a search shows every folder it matches open
      if (this.expanded.has(item.id)) this.expanded.delete(item.id);
      else this.expanded.add(item.id);
      this.render();
      this.list.querySelector(`[data-folder="${CSS.escape(item.id)}"]`)?.focus();
    });
    row.appendChild(toggle);
    return row;
  }

  createItem(item) {
    const row = document.createElement('div');
    row.className = 'picker-item';
    (item.variant || '').split(' ').filter(Boolean).forEach((variant) => row.classList.add(`picker-item--${variant}`));
    const current = item.id === this.currentId;
    row.classList.toggle('is-current', current);

    const choose = document.createElement('button');
    choose.type = 'button';
    choose.className = 'picker-item-choose';
    choose.setAttribute('aria-current', String(current));
    const name = document.createElement('strong');
    name.textContent = item.name;
    const type = document.createElement('small');
    type.textContent = item.type || '';
    const text = document.createElement('span');
    text.className = 'picker-item-text';
    text.append(name, type);
    if (item.tag) {
      const tag = document.createElement('span');
      tag.className = 'picker-item-tag';
      tag.textContent = item.tag;
      choose.appendChild(tag);
    }
    choose.appendChild(text);
    if (item.badge) {
      const badge = document.createElement('span');
      badge.className = 'picker-item-badge';
      badge.textContent = item.badge.text;
      badge.title = item.badge.title || '';
      badge.classList.toggle('is-unsaved', Boolean(item.badge.muted));
      choose.appendChild(badge);
    }
    choose.addEventListener('click', () => {
      this.close({ focusButton: true });
      if (item.id !== this.currentId) this.onChoose(item);
    });
    row.appendChild(choose);

    if (item.remove) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'picker-item-remove';
      remove.textContent = '✕';
      remove.title = item.remove.title;
      remove.setAttribute('aria-label', item.remove.title);
      remove.addEventListener('click', () => item.remove.run());
      row.appendChild(remove);
    }
    return row;
  }

  // Arrow keys move between items, Escape closes.
  handleKey(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close({ focusButton: true });
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const items = [...this.list.querySelectorAll('.picker-item-choose')];
    if (!items.length) return;
    const index = items.indexOf(document.activeElement);
    const next = event.key === 'ArrowDown'
      ? items[(index + 1) % items.length]
      : items[index <= 0 ? items.length - 1 : index - 1];
    next.focus();
  }
}
