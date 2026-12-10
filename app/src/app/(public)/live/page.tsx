"use client";
import { notFound } from "next/navigation";
import { useFeatureFlags } from "@/components/shared/FeatureFlagsProvider";
import LiveDirectory from "@/components/izbeau/LiveDirectory";
export default function LiveSearchPage() {
  const { liveCommerce } = useFeatureFlags();
  if (!liveCommerce) notFound();
  return <LiveDirectory />;
}
