/**
 * Supabase adapter for the store. The anon key is public by design: row level
 * security in supabase/schema.sql is what keeps one account's rows away from another's.
 */

export function createSupabaseAdapter(client, userId) {
  if (!client) throw new Error("Supabase client missing");
  if (!userId) throw new Error("No signed-in user");

  const table = (name) => client.from(name);

  return {
    async listSolved() {
      // PostgREST answers at most 1000 rows per request, so page until it runs out.
      // Without this a large account silently looked like a 1000-problem account.
      const PAGE = 1000;
      const rows = [];
      for (let from = 0; from < 20000; from += PAGE) {
        const { data, error } = await table("solved_problems")
          .select("problem_key,contest_id,problem_index,name,rating,tags,source,solved_at")
          .eq("user_id", userId)
          .order("solved_at", { ascending: false })
          .order("problem_key", { ascending: true })
          .range(from, from + PAGE - 1);
        if (error) throw new Error(error.message);
        rows.push(...(data ?? []));
        if (!data || data.length < PAGE) break;
      }
      return rows;
    },

    async upsertSolved(rows) {
      if (!rows.length) return 0;
      const payload = rows.map((row) => ({
        user_id: userId,
        problem_key: row.problem_key,
        contest_id: row.contest_id ?? null,
        problem_index: row.problem_index ?? "",
        name: row.name ?? "",
        rating: row.rating ?? null,
        tags: row.tags ?? [],
        source: row.source ?? "manual",
        solved_at: row.solved_at ?? new Date().toISOString(),
      }));
      // Large accounts produce thousands of rows; send them in batches so one request
      // never gets near the API payload limit.
      const BATCH = 400;
      for (let start = 0; start < payload.length; start += BATCH) {
        const { error } = await table("solved_problems").upsert(payload.slice(start, start + BATCH), {
          onConflict: "user_id,problem_key",
          ignoreDuplicates: true,
        });
        if (error) throw new Error(error.message);
      }
      return payload.length;
    },

    async deleteSolved(problemKey) {
      const { error } = await table("solved_problems").delete().eq("user_id", userId).eq("problem_key", problemKey);
      if (error) throw new Error(error.message);
      return true;
    },

    async getProfileRow() {
      const { data, error } = await table("profiles")
        .select("handle,cf_rating,cf_max_rating,cf_rank")
        .eq("user_id", userId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data ?? null;
    },

    async saveProfileRow(patch) {
      const payload = {
        user_id: userId,
        handle: patch.handle ?? null,
        cf_rating: patch.cf_rating ?? null,
        cf_max_rating: patch.cf_max_rating ?? null,
        cf_rank: patch.cf_rank ?? "unrated",
        updated_at: new Date().toISOString(),
      };
      const { data, error } = await table("profiles").upsert(payload, { onConflict: "user_id" }).select().maybeSingle();
      if (error) throw new Error(error.message);
      return data ?? payload;
    },
  };
}
