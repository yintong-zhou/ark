import { useEffect, useRef } from 'react';

export function SlimeImage({ src, phase }: { src: string; phase: string }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const image = ref.current;
    if (!image) return;
    let visible = false;
    const update = () => {
      image.style.animationPlayState = visible && !document.hidden ? 'running' : 'paused';
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    observer.observe(image);
    document.addEventListener('visibilitychange', update);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  const offset = [...phase].reduce((sum, character) => sum + character.charCodeAt(0), 0) % 28;
  return <img ref={ref} src={src} alt="" className="slime-avatar h-full w-full object-contain" style={{ animationDelay: `-${offset / 10}s` }} />;
}
