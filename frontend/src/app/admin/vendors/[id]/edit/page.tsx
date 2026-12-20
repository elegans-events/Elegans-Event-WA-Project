"use client";
import { useParams } from "next/navigation";
import { VendorForm } from "@/features/Vendors";
export default function Page() { const { id } = useParams<{ id: string }>(); return <VendorForm id={id} />; }
