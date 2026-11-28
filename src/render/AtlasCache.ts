export class AtlasCache {
  private patterns = new Map<string, CanvasPattern>();

  public getPattern(ctx: CanvasRenderingContext2D, key: string): CanvasPattern | null {
    const existing = this.patterns.get(key);
    if (existing) return existing;
    if (typeof document === 'undefined') return null;

    const tile = document.createElement('canvas');
    tile.width = 24;
    tile.height = 24;
    const tctx = tile.getContext('2d');
    if (!tctx) return null;

    if (key === 'dots') {
      tctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      tctx.beginPath();
      tctx.arc(6, 6, 2.2, 0, Math.PI * 2);
      tctx.arc(18, 18, 2.2, 0, Math.PI * 2);
      tctx.fill();
    } else if (key === 'stripes') {
      tctx.strokeStyle = 'rgba(20, 24, 31, 0.16)';
      tctx.lineWidth = 3;
      tctx.beginPath();
      tctx.moveTo(-4, 24);
      tctx.lineTo(24, -4);
      tctx.moveTo(4, 28);
      tctx.lineTo(28, 4);
      tctx.stroke();
    } else if (key === 'chevron') {
      tctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      tctx.lineWidth = 2;
      tctx.beginPath();
      tctx.moveTo(0, 12);
      tctx.lineTo(12, 4);
      tctx.lineTo(24, 12);
      tctx.moveTo(0, 22);
      tctx.lineTo(12, 14);
      tctx.lineTo(24, 22);
      tctx.stroke();
    } else if (key === 'grid' || key === 'steel_girder') {
      tctx.strokeStyle = 'rgba(20, 24, 31, 0.14)';
      tctx.lineWidth = 1.5;
      tctx.strokeRect(0.5, 0.5, 23, 23);
      tctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      tctx.beginPath();
      tctx.arc(4, 4, 1.5, 0, Math.PI * 2);
      tctx.arc(20, 4, 1.5, 0, Math.PI * 2);
      tctx.arc(4, 20, 1.5, 0, Math.PI * 2);
      tctx.arc(20, 20, 1.5, 0, Math.PI * 2);
      tctx.fill();
    } else if (key === 'pine_wood') {
      tctx.strokeStyle = 'rgba(92, 56, 28, 0.22)';
      tctx.lineWidth = 1.5;
      for (let y = 4; y < 24; y += 6) {
        tctx.beginPath();
        tctx.moveTo(0, y);
        tctx.bezierCurveTo(8, y - 2, 16, y + 2, 24, y);
        tctx.stroke();
      }
    } else if (key === 'granite_stone') {
      tctx.fillStyle = 'rgba(20, 24, 31, 0.14)';
      tctx.fillRect(3, 4, 3, 2);
      tctx.fillRect(15, 11, 4, 3);
      tctx.fillRect(8, 18, 3, 2);
      tctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      tctx.fillRect(12, 3, 2, 2);
      tctx.fillRect(4, 14, 2, 2);
    } else if (key === 'tempered_glass' || key === 'glacial_ice') {
      tctx.strokeStyle = 'rgba(255, 255, 255, 0.30)';
      tctx.lineWidth = 2;
      tctx.beginPath();
      tctx.moveTo(2, 22);
      tctx.lineTo(22, 2);
      tctx.stroke();
    } else if (key === 'nitro_barrel') {
      tctx.fillStyle = 'rgba(255, 210, 60, 0.25)';
      tctx.fillRect(0, 8, 24, 4);
      tctx.fillRect(0, 18, 24, 4);
    } else if (key === 'rubber_bumper') {
      tctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      tctx.beginPath();
      tctx.arc(12, 12, 4, 0, Math.PI * 2);
      tctx.fill();
    }

    const pat = ctx.createPattern(tile, 'repeat');
    if (pat) {
      this.patterns.set(key, pat);
      return pat;
    }
    return null;
  }
}
