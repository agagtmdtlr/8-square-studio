/**
 * 그림이 다 준비될 때까지 캔버스를 가리고 안내 한 줄을 띄운다 (`ContentInstance.loaded`가 있는 콘텐츠).
 * 덜 만들어진 장면(잎이 아직 없는 나무)이 보이지 않게 한다. 캔버스는 투명하게만 두어 크기·초점·포인터 잠금은 그대로다.
 */
export class LoadingCover {
  private readonly label = document.createElement('p');

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.label.className = 'loading-label';
    this.label.setAttribute('role', 'status');
    this.label.textContent = '장면을 불러오는 중…';
  }

  show(): void {
    this.canvas.classList.add('is-loading');
    document.body.append(this.label);
  }

  hide(): void {
    this.canvas.classList.remove('is-loading');
    this.label.remove();
  }
}
