"use client";
import { useParams } from "next/navigation";
import { EventForm } from "@/features/Events";
export default function Page() { const { id } = useParams<{ id: string }>(); return <EventForm id={id} />; }
