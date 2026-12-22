import Image from "next/image";

type Props = {
  name: string;
  alt: string;
  className?: string;
  sizes?: string;
  priority?: boolean;
  position?: string;
};

/** Fills its (relatively positioned) parent. */
export default function Img({ name, alt, className = "", sizes = "(min-width: 768px) 33vw, 100vw", priority = false, position }: Props) {
  return (
    <Image
      src={`/images/${name}.jpg?v=20261221-sharp`}
      alt={alt}
      fill
      sizes={sizes}
      priority={priority}
      loading={priority ? undefined : "lazy"}
      style={position ? { objectPosition: position } : undefined}
      className={`lazy-image object-cover ${className}`}
    />
  );
}
