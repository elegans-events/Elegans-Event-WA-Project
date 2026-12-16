import Image from "next/image";

type Props = {
  name: string;
  alt: string;
  className?: string;
  sizes?: string;
  priority?: boolean;
};

/** Fills its (relatively positioned) parent. */
export default function Img({ name, alt, className = "", sizes = "(min-width: 768px) 33vw, 100vw", priority = false }: Props) {
  return (
    <Image
      src={`/images/${name}.jpg?v=20261216-hires`}
      alt={alt}
      fill
      sizes={sizes}
      priority={priority}
      className={`object-cover ${className}`}
    />
  );
}
