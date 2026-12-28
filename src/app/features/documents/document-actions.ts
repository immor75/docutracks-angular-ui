import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { DocumentAction } from '../../core/documents-models';
import { CLASSIC } from '../../core/paths';
import { Session } from '../../core/session';
import { Icon, IconName } from '../../ui/icon';
import { IN_APP, PAGE_ACTIONS } from './actions/doc-action-runner';

/** Shown as buttons, in this order, when they can run; the rest go in «Περισσότερα». */
const PRIMARY = ['UiAssign', 'UiAnswer', 'UiSign', 'UiSendToSign', 'UiSend', 'UiArchive', 'UiNotify', 'UiUnArchive', 'UiEdit'];

const ICON: Record<string, IconName> = {
  UiCancel: 'close',
  UiChangeCreator: 'user-check',
  UiFreeze: 'archive',
  UiUnfreeze: 'undo',
  UiAssign: 'user-add',
  UiUnAssign: 'undo',
  UiAnswer: 'return',
  UiSend: 'send',
  UiSendToChild: 'send',
  UiSendToFirstLevelChild: 'send',
  UiSendToSign: 'send',
  UiSign: 'edit',
  UiArchive: 'archive',
  UiUnArchive: 'undo',
  UiNotify: 'share',
  UiInform: 'share',
  UiReturn: 'return',
  UiEdit: 'edit',
  UiClone: 'copy',
  UiDelete: 'trash',
  UiViewHist: 'clock',
  UiUnSign: 'undo',
  UiGrabSxedio: 'user-check',
  UiConvertSxedio: 'send',
  UiConvertSxedioAndUploadFile: 'upload',
  UiAssignSxedio: 'user-add',
  UiAssignForConsult: 'user-add',
  UiRegisterConsult: 'edit',
  UiSendForApproval: 'send',
  UiTaskAssignment: 'user-add',
  UiValidateTaskAssignment: 'user-check',
  UiForwardMainProtocol: 'send',
  UiForwardForProcessing: 'send',
  UiCreateExactCopy: 'copy',
  UiSignatureVerifiersNotification: 'share',
  UiAddDoc: 'upload',
  UiInvertDocument: 'return',
  UiRestoreDocument: 'undo',
  UiAdminInitialize: 'trash',
  UiDiavgeiaPublish: 'external',
  UiDiavgeiaEdit: 'edit',
  UiKimdisPublish: 'external',
  UiNationalPrintHousePublish: 'external',
  UiPolitisUpdate: 'external',
  UiSitePublish: 'external',
  UiSendForSitePublish: 'send',
  UiSendForOrgDefinition: 'send',
  UiPublishToPublicBenefit: 'external',
  UiRepetition: 'refresh',
  UiEditSignatures: 'edit',
  UiAssignToDifferentDepartments: 'user-add',
  UiKimdisApiPublish: 'external',
  UiApprove: 'done',
  ProtocolApp_FoldersModule_UiCreateFolder: 'folder',
  ProtocolApp_PersonalFoldersModule_UiAddDocumentToPersonalFolder: 'folder',
};

/** Sections of «Περισσότερα», in this order; what opens the classic UI goes last, on its own. */
type Section = 'move' | 'inform' | 'publish' | 'create' | 'state' | 'view' | 'other' | 'classic';
const SECTION_LABEL: Record<Section, string> = {
  move: 'Διακίνηση',
  inform: 'Ενημέρωση',
  publish: 'Δημοσιεύσεις',
  create: 'Δημιουργία',
  state: 'Κατάσταση',
  view: 'Στοιχεία και προβολή',
  other: 'Άλλες',
  classic: 'Στο κλασικό UI',
};
const SECTION_ORDER: Section[] = ['move', 'inform', 'publish', 'create', 'state', 'view', 'other', 'classic'];
const SECTION: Record<string, Section> = {
  UiAssign: 'move', UiAssignForConsult: 'move', UiUnAssign: 'move', UiSend: 'move', UiSendToChild: 'move',
  UiSendToFirstLevelChild: 'move', UiForwardMainProtocol: 'move', UiReturn: 'move', UiAnswer: 'move',
  UiSendToSign: 'move', UiSign: 'move', UiUnSign: 'move', UiGrabSxedio: 'move', UiAssignSxedio: 'move',
  UiRegisterConsult: 'move', UiSendForApproval: 'move', UiTaskAssignment: 'move', UiValidateTaskAssignment: 'move',
  UiForwardForProcessing: 'move', UiApprove: 'move', UiEditSignatures: 'move', UiAssignToDifferentDepartments: 'move',
  UiNotify: 'inform', UiInform: 'inform', UiSignatureVerifiersNotification: 'inform',
  UiDiavgeiaPublish: 'publish', UiDiavgeiaEdit: 'publish', UiKimdisPublish: 'publish', UiKimdisApiPublish: 'publish', UiNationalPrintHousePublish: 'publish',
  UiPolitisUpdate: 'publish', UiSitePublish: 'publish', UiSendForSitePublish: 'publish', UiPublishToPublicBenefit: 'publish',
  UiSendForOrgDefinition: 'move',
  UiClone: 'create', UiRepetition: 'create', UiCreateExactCopy: 'create', UiConvertSxedio: 'create',
  UiConvertSxedioAndUploadFile: 'create',
  UiArchive: 'state', UiUnArchive: 'state', UiFreeze: 'state', UiUnfreeze: 'state', UiCancel: 'state', UiDelete: 'state',
  UiRestoreDocument: 'state', UiAdminInitialize: 'state', UiInvertDocument: 'state',
  UiAddDoc: 'view', UiEdit: 'view', UiChangeCreator: 'view', UiViewHist: 'view', UiViewDocDetails: 'view',
};
/** Codes of other modules end with the action (ProtocolApp_FoldersModule_UiCreateFolder). */
const sectionOf = (code: string, local: boolean): Section =>
  !local ? 'classic' : (SECTION[code] ?? SECTION[code.slice(code.lastIndexOf('_') + 1)] ?? (/Folder/.test(code) ? 'create' : 'other'));

/** In this UI already: the history tab here, dialogs (IN_APP) and pages (PAGE_ACTIONS). */
const LOCAL = new Set(['UiViewHist']);
const inApp = (code: string) => LOCAL.has(code) || IN_APP.has(code) || PAGE_ACTIONS.has(code);

let seq = 0;

/**
 * The actions of a document. Those that can run now: the common ones as buttons, the rest
 * in a native popover menu. Those that cannot are listed too, greyed, with the server's reason,
 * so the user knows why instead of guessing (the Razor view only shows it on hover).
 */
@Component({
  selector: 'app-document-actions',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (a of inline(); track a.Code) {
      <a class="btn" [href]="href(a)" (click)="click($event, a)">
        <app-icon [name]="icon(a)" [size]="18" />
        <span>{{ a.Name }}</span>
        @if (!isInApp(a)) {
          <app-icon name="external" [size]="14" class="ext" /><span class="sr-only">(κλασικό UI)</span>
        }
      </a>
    }
    @if (actions().length > inline().length) {
      <button #trigger type="button" class="btn" [attr.popovertarget]="menuId" aria-haspopup="menu">
        <app-icon name="more" [size]="18" />
        <span>Περισσότερα</span>
      </button>
      <div #menu [id]="menuId" popover class="menu" tabindex="-1" (toggle)="onToggle($event)" (keydown)="menuKey($event)">
        @if (more().length > 9) {
          <div class="menu__find">
            <app-icon name="search" [size]="16" />
            <input
              type="search"
              class="find"
              placeholder="Αναζήτηση ενέργειας…"
              aria-label="Αναζήτηση ενέργειας"
              [attr.aria-controls]="menuId + '-list'"
              [value]="query()"
              (input)="query.set($any($event.target).value)"
              (keydown)="findKey($event)"
            />
          </div>
        }
        <div role="menu" tabindex="-1" [id]="menuId + '-list'" aria-label="Ενέργειες εγγράφου">
          @for (g of groups(); track g.key) {
            <div role="group" [attr.aria-labelledby]="menuId + '-' + g.key">
              <p class="menu__title" role="presentation" [id]="menuId + '-' + g.key">{{ g.label }}</p>
              @for (a of g.items; track a.Code) {
                <a role="menuitem" class="item" [href]="href(a)" (click)="click($event, a)">
                  <app-icon [name]="icon(a)" [size]="16" />
                  <span>{{ a.Name }}</span>
                  @if (!isInApp(a)) {
                    <app-icon name="external" [size]="14" class="ext" /><span class="sr-only">(κλασικό UI)</span>
                  }
                </a>
              }
            </div>
          }
          @if (off().length && !query()) {
            <div role="group" aria-label="Μη διαθέσιμες τώρα" class="off">
              <button
                type="button"
                role="menuitem"
                class="off__toggle"
                [attr.aria-expanded]="offOpen()"
                (click)="offOpen.set(!offOpen())"
              >
                <span class="chev" aria-hidden="true"></span> Μη διαθέσιμες τώρα ({{ off().length }})
              </button>
              @for (a of off(); track a.Code) {
                <div role="menuitem" class="item item--off" aria-disabled="true" tabindex="-1" [hidden]="!offOpen()">
                  <app-icon [name]="icon(a)" [size]="16" />
                  <span>
                    {{ a.Name }}
                    @if (a.Reason) {
                      <small>{{ a.Reason }}</small>
                    }
                  </span>
                </div>
              }
            </div>
          }
        </div>
        @if (query() && !groups().length) {
          <p class="menu__empty" role="status">Καμία ενέργεια για «{{ query() }}».</p>
        }
      </div>
    }
  `,
  styles: `
    :host { display: flex; flex-wrap: wrap; gap: var(--s-2); }
    .menu {
      position: fixed; inset: auto; margin: 0; width: min(380px, calc(100vw - 32px)); max-height: min(70dvh, 560px); overflow: auto;
      padding: var(--s-2); border: 1px solid var(--shade-3); border-radius: var(--r-lg); background: var(--white); box-shadow: var(--shadow-2);
    }
    .menu__find {
      position: sticky; top: calc(-1 * var(--s-2)); z-index: 1; display: flex; align-items: center; gap: var(--s-2);
      margin: calc(-1 * var(--s-2)) calc(-1 * var(--s-2)) var(--s-1); padding: var(--s-2) var(--s-3);
      border-bottom: 1px solid var(--shade-2); background: var(--white); color: var(--secondary);
    }
    .find { flex: 1; min-width: 0; height: 30px; border: 0; background: transparent; font: inherit; font-size: var(--fs-small); color: var(--body); }
    .find:focus { outline: none; }
    .menu__empty { margin: var(--s-3) var(--s-2); font-size: var(--fs-small); color: var(--secondary); }
    .off { margin-top: var(--s-1); border-top: 1px solid var(--shade-2); }
    .off__toggle {
      display: flex; align-items: center; gap: var(--s-2); width: 100%; margin: var(--s-1) 0 0; padding: var(--s-2);
      border: 0; border-radius: var(--r-md); background: none; cursor: pointer; text-align: left;
      font-size: var(--fs-tiny); font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--secondary);
    }
    .off__toggle:hover { background: var(--hover); }
    .off__toggle:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
    .chev { width: 6px; height: 6px; border-right: 1.5px solid currentColor; border-bottom: 1.5px solid currentColor; transform: rotate(-45deg); transition: transform 0.12s; }
    .off__toggle[aria-expanded='true'] .chev { transform: rotate(45deg); }
    .menu__title { margin: var(--s-2) var(--s-2) var(--s-1); font-size: var(--fs-tiny); font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--secondary); }
    .menu__note { margin: var(--s-2); padding-top: var(--s-2); border-top: 1px solid var(--shade-2); font-size: var(--fs-tiny); color: var(--secondary); }
    .item {
      display: flex; align-items: flex-start; gap: var(--s-2); padding: var(--s-2); border-radius: var(--r-md);
      color: var(--body); text-decoration: none; font-size: var(--fs-small); line-height: var(--lh-small);
    }
    a.item:hover, .item:focus-visible { background: var(--hover); outline: 2px solid var(--accent); outline-offset: -2px; }
    a.item:hover { outline: none; }
    .item app-icon { margin-top: 1px; }
    .item--off { color: var(--shade-6); }
    .ext { margin-left: auto; color: var(--secondary); }
    .btn .ext { margin-left: 0; }
    .menu__note app-icon { vertical-align: -2px; }
    .item--off small { display: block; margin-top: 2px; font-size: var(--fs-tiny); line-height: var(--lh-tiny); color: var(--secondary); }
  `,
})
export class DocumentActions {
  private readonly session = inject(Session);

  readonly documentId = input.required<number>();
  readonly actions = input.required<DocumentAction[]>();
  readonly inlineCount = input(3);
  /** An action this UI handles itself: «Ιστορικό» opens the tab, the rest open their dialog. */
  readonly local = output<DocumentAction>();

  protected readonly menuId = `doc-actions-${++seq}`;
  private readonly menu = viewChild<ElementRef<HTMLElement>>('menu');
  private readonly trigger = viewChild<ElementRef<HTMLElement>>('trigger');

  private readonly enabled = computed(() => this.actions().filter((a) => a.Enabled));
  protected readonly inline = computed(() =>
    PRIMARY.map((c) => this.enabled().find((a) => a.Code === c))
      .filter((a): a is DocumentAction => !!a)
      .slice(0, this.inlineCount()),
  );
  protected readonly more = computed(() => this.enabled().filter((a) => !this.inline().includes(a)));
  protected readonly off = computed(() => this.actions().filter((a) => !a.Enabled));

  /** Text typed in the menu's search box (long menus only). */
  protected readonly query = signal('');
  protected readonly offOpen = signal(false);
  /** The menu's actions in sections, filtered by the search box. */
  protected readonly groups = computed(() => {
    const q = this.query().trim().toLocaleLowerCase('el');
    const items = this.more().filter((a) => !q || a.Name.toLocaleLowerCase('el').includes(q));
    return SECTION_ORDER.map((key) => ({
      key,
      label: SECTION_LABEL[key],
      items: items.filter((a) => sectionOf(a.Code, inApp(a.Code)) === key),
    })).filter((g) => g.items.length);
  });

  protected isInApp(a: DocumentAction): boolean {
    return inApp(a.Code);
  }

  protected icon(a: DocumentAction): IconName {
    return ICON[a.Code] ?? 'file';
  }

  /**
   * In-app actions keep the classic URL as their href: a middle or Ctrl click still opens the
   * classic form in a new tab, a plain click opens the dialog here.
   */
  protected href(a: DocumentAction): string {
    return LOCAL.has(a.Code) ? '#' : CLASSIC.documentAction(this.session.groupId(), a.Code, this.documentId());
  }

  protected click(event: MouseEvent, a: DocumentAction): void {
    if (!inApp(a.Code) || event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    (event.currentTarget as HTMLElement).closest<HTMLElement>('[popover]')?.hidePopover();
    this.local.emit(a);
  }

  /** Places the menu under its button (kept inside the viewport) and focuses the first item. */
  protected onToggle(event: Event): void {
    const menu = this.menu()?.nativeElement;
    const btn = this.trigger()?.nativeElement;
    if (!menu || !btn || (event as ToggleEvent).newState !== 'open') return;
    const r = btn.getBoundingClientRect();
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    const left = r.left + w <= window.innerWidth - 8 ? r.left : Math.max(8, r.right - w);
    const below = r.bottom + 4 + h <= window.innerHeight - 8;
    menu.style.left = `${left}px`;
    menu.style.top = `${below ? r.bottom + 4 : Math.max(8, r.top - 4 - h)}px`;
    this.query.set('');
    (menu.querySelector<HTMLElement>('.find') ?? menu.querySelector<HTMLElement>('[role=menuitem]'))?.focus();
  }

  /** In the search box: Enter runs the first match. */
  protected findKey(event: KeyboardEvent): void {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    this.menu()?.nativeElement.querySelector<HTMLElement>('a[role=menuitem]')?.click();
  }

  /** Arrows, Home and End move between items (WAI-ARIA menu). */
  protected menuKey(event: KeyboardEvent): void {
    if ((event.target as HTMLElement).classList.contains('find') && (event.key === 'Home' || event.key === 'End')) return;
    const items = [...(this.menu()?.nativeElement.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])].filter((el) => !el.hidden);
    const i = items.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (event.key === 'ArrowDown') next = (i + 1) % items.length;
    else if (event.key === 'ArrowUp') next = (i - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    if (next < 0) return;
    event.preventDefault();
    items[next]?.focus();
  }
}
