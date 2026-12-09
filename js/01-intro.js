
    // =========================================================================
    // 0. ĐIỀU KHIỂN HIỆU ỨNG MỞ ĐẦU (INTRO SPLASH ~3.0 GIÂY)
    // =========================================================================
    let introDismissed = false;
    function dismissIntroOverlay() {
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

    (function runIntroSequence() {
        const captionEl = document.getElementById('intro-status-caption');
        const steps = [
            { delay: 850, text: "Quét 48 đỉnh núi & tầng nghịch nhiệt..." },
            { delay: 1750, text: "Đồng bộ vệ tinh Himawari & Google Maps..." },
            { delay: 2450, text: "Sẵn sàng hành trình • Chúc bạn săn mây đẹp!" }
        ];
        steps.forEach(s => {
            setTimeout(() => {
                if (!introDismissed && captionEl) captionEl.textContent = s.text;
            }, s.delay);
        });
        // Bắt đầu hiệu ứng mờ thoát ở 2.65s -> hoàn tất biến mất trọn vẹn ở ~3.3s
        setTimeout(dismissIntroOverlay, 2650);
    })();

