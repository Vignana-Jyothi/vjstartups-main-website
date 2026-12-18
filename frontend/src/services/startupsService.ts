import axios from "axios";
import { StartupListItem } from "@/types/startup";
import { API_BASE } from "@/config/api";

export async function fetchStartups(minStage?: number): Promise<StartupListItem[]> {
  const params = minStage ? { minStage } : undefined;
  const response = await axios.get<StartupListItem[]>(`${API_BASE}/startup-api`, {
    params,
  });
  return response.data;
}

export async function fetchStartupById(id: string): Promise<StartupListItem> {
  const response = await axios.get<StartupListItem>(`${API_BASE}/startup-api/${id}`);
  return response.data;
}

export async function upvoteStartup(id: string): Promise<number> {
  const response = await axios.post<{ upvotes: number }>(
    `${API_BASE}/startup-api/${id}/upvote`
  );
  return response.data.upvotes;
}

export async function deleteStartup(id: string, sessionToken?: string): Promise<void> {
  await axios.delete(
    `${API_BASE}/startup-api/${id}`,
    sessionToken ? { headers: { Authorization: `Bearer ${sessionToken}` } } : undefined
  );
}
