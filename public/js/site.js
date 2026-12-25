// X embeds load only when the story section is close, so the first screen stays fast.
(() => {
  const story = document.getElementById('story');
  if (!story || !('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return;
    io.disconnect();
    const s = document.createElement('script');
    s.src = 'https://platform.twitter.com/widgets.js';
    s.async = true;
    document.head.append(s);
  }, { rootMargin: '600px' });
  io.observe(story);
})();
