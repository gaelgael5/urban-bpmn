import type { ToolGroup } from '../contract/types.ts';

/** A tool armed for placement. */
export interface ArmedTool {

  /** Always 'host' for urban-bpmn (every tool comes from the host). */
  kind: string;

  /** Tool key (passed to the drop delegate). */
  cle?: string;
}

export interface ToolboxOptions {

  /** Element the toolbox panel is rendered into. */
  container: HTMLElement;

  /** Called when a tool is selected (armed) or cleared (null). */
  onArm: (tool: ArmedTool | null) => void;

  /** Called when a tool is dragged and dropped (viewport coordinates). */
  onDrop?: (tool: ArmedTool, clientX: number, clientY: number) => void;
}

/**
 * The toolbox panel. Its whole content comes from the host (groups,
 * labels, icons, keys), in the host's order. No catalogue of icons or
 * types is embedded. Same conventions as the urban-archimate toolbox.
 */
export class Toolbox {

  private _container: HTMLElement;
  private _onArm: ToolboxOptions['onArm'];
  private _onDrop: ToolboxOptions['onDrop'];

  private _groups: ToolGroup[] = [];
  private _filter = '';
  private _armed: { element: HTMLElement, tool: ArmedTool } | null = null;
  private _suppressClick = false;

  private _list: HTMLElement;
  private _status: HTMLElement;

  constructor(options: ToolboxOptions) {
    this._container = options.container;
    this._onArm = options.onArm;
    this._onDrop = options.onDrop;

    this._container.classList.add('ub-toolbox');

    const search = document.createElement('input');
    search.type = 'search';
    search.placeholder = 'Rechercher un outil…';
    search.className = 'ub-toolbox-recherche';
    search.style.cssText = 'width: 100%; box-sizing: border-box; margin-bottom: 8px';
    search.addEventListener('input', () => {
      this._filter = search.value.trim().toLowerCase();
      this._render();
    });
    this._container.appendChild(search);

    this._list = document.createElement('div');
    this._list.className = 'ub-toolbox-groupes';
    this._container.appendChild(this._list);

    this._status = document.createElement('div');
    this._status.className = 'ub-toolbox-statut';
    this._status.style.cssText = 'margin-top: 8px; font-size: 12px';
    this._container.appendChild(this._status);

    this._render();
  }

  /** Replaces the host groups (after a load or a delegates change). */
  setGroups(groups: ToolGroup[]): void {
    this._groups = groups || [];
    this._render();
  }

  /** Shows the busy indicator while the host answers a drop. */
  setBusy(busy: boolean): void {
    this._status.classList.toggle('ub-toolbox-occupe', busy);
    this._status.textContent = busy ? 'Pose en cours…' : '';
  }

  /** Displays an error message (e.g. from the host). */
  showError(message: string): void {
    this._status.classList.remove('ub-toolbox-occupe');
    this._status.textContent = message;
    this._status.classList.add('ub-toolbox-erreur');
    this._status.style.color = '#b00020';
  }

  clearError(): void {
    this._status.textContent = '';
    this._status.classList.remove('ub-toolbox-erreur');
    this._status.style.color = '';
  }

  /** Clears the armed tool (after a placement or an escape). */
  disarm(): void {
    if (this._armed) {
      this._armed.element.classList.remove('ub-outil-arme');
      this._armed.element.style.outline = '';
      this._armed = null;
    }
  }

  destroy(): void {
    this._container.classList.remove('ub-toolbox');
    this._container.innerHTML = '';
  }

  private _arm(element: HTMLElement, tool: ArmedTool): void {
    if (this._armed && this._armed.element === element) {

      // clicking the armed tool again disarms it
      this.disarm();
      this._onArm(null);
      return;
    }

    this.disarm();
    this.clearError();

    element.classList.add('ub-outil-arme');
    element.style.outline = '2px solid var(--ub-accent, #1a73e8)';
    this._armed = { element, tool };
    this._onArm(tool);
  }

  /**
   * Drag of a tool button: past a small threshold the button follows
   * the pointer as a ghost (icon and label), and releasing it hands
   * the drop point to the host of the panel. Escape, or releasing
   * outside, cancels. A plain click (no movement) still arms. Same
   * mechanism as the urban-archimate toolbox.
   */
  private _beginDrag(
      button: HTMLElement,
      entry: { tool: ArmedTool, libelle: string, icone?: string },
      down: PointerEvent
  ): void {

    const threshold = 6;
    let ghost: HTMLElement | null = null;

    const cleanup = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', onKey);

      if (ghost) {
        ghost.remove();
        ghost = null;
        button.classList.remove('ub-outil-glisse');

        // the browser fires a click on the button right after the
        // pointer is released: it must not arm the tool just dropped
        this._suppressClick = true;
        setTimeout(() => { this._suppressClick = false; }, 0);
      }
    };

    const move = (event: PointerEvent) => {
      if (!ghost) {
        if (Math.hypot(event.clientX - down.clientX,
          event.clientY - down.clientY) < threshold) {
          return;
        }

        ghost = document.createElement('div');
        ghost.className = 'ub-outil-fantome';
        ghost.style.cssText = [
          'position: fixed',
          'display: flex',
          'align-items: center',
          'gap: 6px',
          'padding: 4px 8px',
          'border: 1px solid var(--ub-bordure, #ddd)',
          'border-radius: 4px',
          'background: var(--ub-fond, #fff)',
          'box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2)',
          'font: 13px/1.4 var(--ub-police, system-ui, sans-serif)',
          'pointer-events: none',
          'z-index: 30'
        ].join(';');

        if (entry.icone) {
          const icon = document.createElement('span');
          icon.style.cssText = 'width: 16px; height: 16px; flex: 0 0 16px';

          if (entry.icone.trim().startsWith('<svg')) {
            icon.innerHTML = entry.icone;
          } else {
            const img = document.createElement('img');
            img.src = entry.icone;
            img.alt = '';
            img.style.cssText = 'width: 100%; height: 100%';
            icon.appendChild(img);
          }

          ghost.appendChild(icon);
        }

        const label = document.createElement('span');
        label.textContent = entry.libelle;
        ghost.appendChild(label);

        this._container.appendChild(ghost);
        button.classList.add('ub-outil-glisse');

        try {
          button.setPointerCapture(down.pointerId);
        } catch {
          // synthetic pointers (tests) cannot be captured; the window
          // listeners still see every move and the release
        }
      }

      ghost.style.left = `${ event.clientX + 12 }px`;
      ghost.style.top = `${ event.clientY + 12 }px`;
    };

    const up = (event: PointerEvent) => {
      const dragged = !!ghost;

      cleanup();

      if (dragged) {
        this._onDrop!(entry.tool, event.clientX, event.clientY);
      }

      // no movement: the click event will arm the tool as usual
    };

    const cancel = () => cleanup();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        cleanup();
      }
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', onKey);
  }

  private _render(): void {
    this._list.innerHTML = '';
    this._armed = null;

    for (const group of this._groups) {
      this._renderGroup(
        group.libelle || group.id,
        (group.outils || []).map((outil) => ({
          tool: { kind: 'host', cle: outil.cle } as ArmedTool,
          libelle: outil.libelle,
          icone: outil.icone,
          description: outil.description
        })));
    }
  }

  private _renderGroup(
      libelle: string,
      entries: { tool: ArmedTool, libelle: string, icone?: string, description?: string }[]
  ): void {

    const visible = entries.filter((entry) =>
      !this._filter ||
      entry.libelle.toLowerCase().includes(this._filter) ||
      (entry.description || '').toLowerCase().includes(this._filter));

    if (!visible.length) {
      return;
    }

    const section = document.createElement('div');
    section.className = 'ub-toolbox-groupe';
    section.style.marginBottom = '10px';

    const title = document.createElement('div');
    title.className = 'ub-toolbox-groupe-titre';
    title.style.cssText = 'font-weight: 600; margin-bottom: 4px; color: #555';
    title.textContent = libelle;
    section.appendChild(title);

    for (const entry of visible) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ub-outil';
      button.title = entry.description || entry.libelle;
      button.style.cssText = [
        'display: flex',
        'align-items: center',
        'gap: 6px',
        'width: 100%',
        'padding: 4px 6px',
        'border: 1px solid transparent',
        'background: none',
        'cursor: pointer',
        'text-align: left',
        'font: inherit'
      ].join(';');

      if (entry.tool.cle) {
        button.dataset.cle = entry.tool.cle;
      }
      button.dataset.kind = entry.tool.kind;

      const icon = document.createElement('span');
      icon.className = 'ub-outil-icone';
      icon.style.cssText = 'width: 18px; height: 18px; flex: 0 0 18px';

      if (entry.icone) {
        if (entry.icone.trim().startsWith('<svg')) {
          icon.innerHTML = entry.icone;
        } else {
          const img = document.createElement('img');
          img.src = entry.icone;
          img.alt = '';
          img.style.cssText = 'width: 100%; height: 100%';
          icon.appendChild(img);
        }
      }

      const label = document.createElement('span');
      label.className = 'ub-outil-libelle';
      label.textContent = entry.libelle;

      button.appendChild(icon);
      button.appendChild(label);

      button.addEventListener('click', () => {

        // the click fired right after a drag must not re-arm the tool
        if (this._suppressClick) {
          return;
        }

        this._arm(button, entry.tool);
      });

      if (this._onDrop) {
        button.addEventListener('pointerdown', (event) =>
          this._beginDrag(button, entry, event));
      }

      section.appendChild(button);
    }

    this._list.appendChild(section);
  }
}
