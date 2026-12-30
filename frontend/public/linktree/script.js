(() => {
  const yearEl = document.getElementById("year");
  if (yearEl) {
    yearEl.textContent = String(new Date().getFullYear());
  }

  // Animate circular loyalty milestone ring (75% of 169.65 circumference)
  const progressCircle = document.getElementById("loyalty-progress");
  if (progressCircle) {
    const circumference = 2 * Math.PI * 27; // ~169.65
    const targetPercent = 0.75;
    const targetOffset = circumference * (1 - targetPercent);

    requestAnimationFrame(() => {
      setTimeout(() => {
        progressCircle.style.strokeDashoffset = String(targetOffset);
      }, 100);
    });
  }

  // Copy page link button
  const copyBtn = document.getElementById("copy-link-btn");
  const copyLabel = document.getElementById("copy-link-label");

  if (copyBtn && copyLabel) {
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(window.location.href);
        copyBtn.classList.add("is-copied");
        copyLabel.textContent = "Link Copied";
        setTimeout(() => {
          copyBtn.classList.remove("is-copied");
          copyLabel.textContent = "Copy Page Link";
        }, 2000);
      } catch {
        copyLabel.textContent = window.location.href;
      }
    });
  }
})();
