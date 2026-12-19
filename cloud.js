// Sign-in and saved boats in Supabase. The database rules are in supabase/migrations.

const PROBLEMS = {
  user_limit: "You already have 5 saved boats. Delete one to save another.",
  total_limit: "The harbour is full, so no more boats can be saved for now.",
};

// client is a supabase-js client.
export function makeCloud(client) {
  async function call(name, args) {
    const { data, error } = await client.rpc(name, args);
    if (error) throw new Error(PROBLEMS[error.message] ?? "Saving boats isn't working right now.");
    return data;
  }

  return {
    async signedIn() {
      return Boolean((await client.auth.getSession()).data.session);
    },
    async signIn(provider, redirectTo) {
      const { error } = await client.auth.signInWithOAuth({ provider, options: { redirectTo } });
      if (error) throw new Error("Sign-in isn't available right now.");
    },
    signOut: () => client.auth.signOut(),
    create: (state) => call("create_boat", { boat_state: state }), // the new id
    update: (id, state) => call("update_boat", { boat_id: id, boat_state: state }),
    get: (id) => call("get_boat", { boat_id: id }),
    list: () => call("my_boats"),
    remove: (id) => call("delete_boat", { boat_id: id }),
  };
}

export async function loadCloud(config) {
  if (!config) return null;
  const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
  // "pkce" returns from sign-in with ?code=, leaving the #b= part of links alone.
  return makeCloud(createClient(config.url, config.key, { auth: { flowType: "pkce" } }));
}

export function idFromHash(hash) {
  return /^#b=([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.exec(hash)?.[1] ?? null;
}

// Anyone signed in can save anything, so check a loaded boat before drawing it.
export function isBoat(b) {
  const numbers = (...list) => list.every(Number.isFinite);
  return Boolean(b) && typeof b.name === "string" && typeof b.note === "string" &&
    numbers(b.lat, b.lon, b.time, b.launchTime, b.distanceKm, b.start?.[0], b.start?.[1]) &&
    Array.isArray(b.trail) && b.trail.every((p) => numbers(p?.[0], p?.[1], p?.[2])) &&
    Array.isArray(b.log) && b.log.every((l) => numbers(l?.time) && typeof l.text === "string");
}
