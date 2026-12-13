import { createClient } from "@supabase/supabase-js";
import { getTags } from "../src/lib/tags.ts";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;

if (!url || !secretKey) {
  throw new Error(
    "Supabase 환경 변수(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY)가 없습니다.",
  );
}

const client = createClient(url, secretKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const PAGE_SIZE = 1000;
const rows: { id: string; title: string; tags: string[] }[] = [];
let from = 0;

while (true) {
  const { data: page, error } = await client
    .from("posts")
    .select("id, title, tags")
    .order("id")
    .range(from, from + PAGE_SIZE - 1);

  if (error) throw new Error(`태그 조회 실패: ${error.message}`);

  rows.push(...page);
  from += PAGE_SIZE;

  if (page.length < PAGE_SIZE) break;
}

const changes = rows
  .map(({ id, title, tags }) => {
    const next: string[] = getTags(title);
    return { id, title, tags, next };
  })
  .filter(({ tags, next }) => tags.join(",") !== next.join(","));

const apply = process.argv.includes("--apply");

const mode = apply ? "적용" : "미리 보기";
console.log(`[${mode}] 전체 ${rows.length}개 중 ${changes.length}개 변경`);
changes.forEach((change) => {
  console.log(
    `[${change.tags.join(", ")}] → [${change.next.join(", ")}] | ${change.title}`,
  );
});

const diff: Record<string, number> = {};

for (const { tags, next } of changes) {
  for (const tag of next) {
    if (!tags.includes(tag)) diff[tag] = (diff[tag] ?? 0) + 1;
  }
  for (const tag of tags) {
    if (!next.includes(tag)) diff[tag] = (diff[tag] ?? 0) - 1;
  }
}

console.log("태그별 증감:", diff);

if (apply) {
  let errorCnt = 0;
  let successCnt = 0;
  for (let i = 0; i < changes.length; i += 20) {
    const chunk = changes.slice(i, i + 20);
    const result = await Promise.all(
      chunk.map((change) =>
        client.from("posts").update({ tags: change.next }).eq("id", change.id),
      ),
    );
    result.forEach((r, index) => {
      if (r.error) {
        errorCnt += 1;
        console.error(
          `${chunk[index].id} ${chunk[index].title}: ${r.error.message}`,
        );
        process.exitCode = 1;
      } else {
        successCnt += 1;
      }
    });
  }
  console.log(`성공 ${successCnt}개, 실패 ${errorCnt}개`);
}
