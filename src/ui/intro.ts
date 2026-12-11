let introDismissed = false;

export function dismissIntroOverlay(): void {
  if (introDismissed) return;
  introDismissed = true;
  const overlay = document.getElementById('dubao-intro-overlay');
  if (!overlay) return;
  overlay.classList.add('intro-exit');
  setTimeout(() => {
    if (overlay && overlay.parentNode) {
      overlay.parentNode.removeChild(overlay);
    }
  }, 700);
}

export function runIntroSequence(): void {
  const captionEl = document.getElementById('intro-status-caption');
  const steps = [
    { delay: 850, text: 'Quét 49 đỉnh núi & tầng nghịch nhiệt...' },
    { delay: 1750, text: 'Đồng bộ vệ tinh Himawari & Google Maps...' },
    { delay: 2450, text: 'Sẵn sàng hành trình • Chúc bạn săn mây đẹp!' }
  ];
  steps.forEach(s => {
    setTimeout(() => {
      if (!introDismissed && captionEl) captionEl.textContent = s.text;
    }, s.delay);
  });
  setTimeout(dismissIntroOverlay, 2650);
}
