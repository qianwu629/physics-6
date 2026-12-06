/** 视口:世界坐标(米,y 向上)⇆ 屏幕 CSS 像素(y 向下)。滚轮缩放(指针为中心)、空白处拖拽平移。 */
export class Viewport {
  /** 缩放 px/m */
  scale = 100;
  /** 世界原点对应的屏幕偏移(CSS px) */
  ox = 0;
  oy = 0;

  /** 初始化:把世界原点放到画布中心偏下 */
  centerOn(cssW: number, cssH: number): void {
    this.ox = cssW / 2;
    this.oy = cssH * 0.62;
  }

  toScreen(x: number, y: number): [number, number] {
    return [this.ox + x * this.scale, this.oy - y * this.scale];
  }

  toWorld(sx: number, sy: number): [number, number] {
    return [(sx - this.ox) / this.scale, (this.oy - sy) / this.scale];
  }

  /** 以屏幕点 (sx, sy) 为中心缩放 */
  zoomAt(sx: number, sy: number, factor: number): void {
    const next = Math.min(800, Math.max(20, this.scale * factor));
    const k = next / this.scale;
    this.ox = sx - (sx - this.ox) * k;
    this.oy = sy - (sy - this.oy) * k;
    this.scale = next;
  }

  /** 把世界包围盒适配进视口(留边距) */
  fitBounds(minX: number, minY: number, maxX: number, maxY: number, cssW: number, cssH: number): void {
    const bw = Math.max(maxX - minX, 0.5);
    const bh = Math.max(maxY - minY, 0.5);
    this.scale = Math.min(800, Math.max(20, Math.min((cssW * 0.88) / bw, (cssH * 0.8) / bh)));
    this.ox = cssW / 2 - ((minX + maxX) / 2) * this.scale;
    this.oy = cssH / 2 + ((minY + maxY) / 2) * this.scale;
  }

  panBy(dxCss: number, dyCss: number): void {
    this.ox += dxCss;
    this.oy += dyCss;
  }
}
