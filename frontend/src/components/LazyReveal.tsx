"use client";

import { useEffect, useRef, type ReactNode } from "react";

export default function LazyReveal({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          node.classList.add("lazy-reveal-visible");
          observer.unobserve(node);
        }
      },
      { rootMargin: "120px 0px", threshold: 0.08 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return <div ref={ref} className={`lazy-reveal ${className}`}>{children}</div>;
}
