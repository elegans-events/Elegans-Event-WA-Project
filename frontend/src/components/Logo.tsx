import Link from "next/link";
import Image from "next/image";

export default function Logo() {
  return (
    <Link href="/" className="block" aria-label="Elegans Events home">
      <Image
        src="/images/logo.png"
        alt="Elegans Events"
        width={1152}
        height={648}
        priority
        className="h-auto w-28 sm:w-32"
      />
    </Link>
  );
}
