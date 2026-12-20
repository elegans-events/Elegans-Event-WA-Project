"use client";
import { useParams } from "next/navigation";
import { ClientForm } from "@/features/Clients";
export default function Page() { const { id } = useParams<{ id: string }>(); return <ClientForm id={id} />; }
