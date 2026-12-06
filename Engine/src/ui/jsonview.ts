/** JSON 抽屉:查看/编辑场景 DSL,应用/导入/导出。 */
import type { App } from './state';

export class JsonView {
  private readonly drawer = document.getElementById('json-drawer')!;
  private readonly text = document.getElementById('json-text') as HTMLTextAreaElement;
  private readonly msg = document.getElementById('json-msg')!;
  private readonly file = document.getElementById('json-file') as HTMLInputElement;

  constructor(private readonly app: App) {
    document.getElementById('btn-json')!.addEventListener('click', () => {
      this.app.state.jsonVisible = !this.app.state.jsonVisible;
      this.sync();
    });
    document.getElementById('btn-json-apply')!.addEventListener('click', () => this.apply());
    document.getElementById('btn-json-export')!.addEventListener('click', () => this.exportJson());
    document.getElementById('btn-json-import')!.addEventListener('click', () => this.file.click());
    this.file.addEventListener('change', () => this.importJson());
  }

  /** 与场景同步(编辑器获得焦点时不覆盖用户输入) */
  sync(): void {
    this.drawer.hidden = !this.app.state.jsonVisible;
    if (!this.app.state.jsonVisible) return;
    this.msg.textContent = '';
    if (document.activeElement !== this.text) {
      this.text.value = JSON.stringify(this.app.state.dsl, null, 2);
    }
  }

  private apply(): void {
    try {
      const parsed = JSON.parse(this.text.value) as unknown;
      this.app.replace(parsed as never);
      if (this.app.state.compileError) {
        this.showMsg(this.app.state.compileError, false);
      } else {
        this.showMsg('已应用', true);
      }
    } catch (e) {
      this.showMsg(e instanceof Error ? e.message : String(e), false);
    }
  }

  private exportJson(): void {
    const blob = new Blob([JSON.stringify(this.app.state.dsl, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `physis-scene-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  private importJson(): void {
    const f = this.file.files?.[0];
    if (!f) return;
    f.text().then((content) => {
      this.text.value = content;
      this.apply();
      this.file.value = '';
    });
  }

  private showMsg(text: string, ok: boolean): void {
    this.msg.textContent = text;
    this.msg.className = ok ? 'ok' : '';
    // 去掉「场景校验失败:」前缀,面板内更简洁
    if (!ok) this.msg.textContent = text.replace(/^场景校验失败:/, '');
  }
}
