/* GHOSTLINE: synchronizacja ulubionych z kontem Supabase.
   Bez konfiguracji strona pozostaje w trybie lokalnym. */
(() => {
  const configured = () => window.supabase && window.GHOSTLINE_SUPABASE_URL &&
    window.GHOSTLINE_SUPABASE_ANON_KEY &&
    !String(window.GHOSTLINE_SUPABASE_URL).startsWith("WKLEJ_") &&
    !String(window.GHOSTLINE_SUPABASE_ANON_KEY).startsWith("WKLEJ_");
  if (!configured()) return;
  const client = window.supabase.createClient(window.GHOSTLINE_SUPABASE_URL, window.GHOSTLINE_SUPABASE_ANON_KEY);
  window.GHOSTLINE_AUTH = client;

  let lastUserId = null;
  async function syncFavorites() {
    if (!window.GHOSTLINE_ITEMS || typeof favs === "undefined") return;
    const { data: { user } } = await client.auth.getUser();
    if (!user) {
      if (lastUserId) {
        favs.clear();
        try { localStorage.removeItem("gl_favs"); } catch {}
        lastUserId = null;
        if (typeof renderGrid === "function") renderGrid();
        if (typeof renderFavs === "function") renderFavs();
      }
      return;
    }
    if (lastUserId && lastUserId !== user.id) {
      favs.clear();
      try { localStorage.removeItem("gl_favs"); } catch {}
    }
    lastUserId = user.id;
    const { data, error } = await client.from("user_favorites").select("product_key");
    if (error) { console.warn("GHOSTLINE favorites:", error.message); return; }
    const remote = new Set((data || []).map(x => x.product_key));
    // Po zalogowaniu konto jest źródłem prawdy; zapisujemy także lokalne ulubione.
    const local = [...favs];
    for (const key of local) {
      if (!remote.has(key)) {
        const { error: insertError } = await client.from("user_favorites").insert({ user_id:user.id, product_key:key });
        if (insertError) console.warn(insertError.message);
      }
    }
    const merged = new Set([...remote, ...local]);
    favs.clear(); merged.forEach(k => favs.add(k));
    try { localStorage.setItem("gl_favs", JSON.stringify([...favs])); } catch {}
    if (typeof renderGrid === "function") renderGrid();
    if (typeof renderFavs === "function") renderFavs();
  }

  document.addEventListener("click", async event => {
    const button = event.target.closest(".fav");
    if (!button) return;
    // Listener działa po głównym handlerze strony, który aktualizuje favs.
    setTimeout(async () => {
      const { data: { user } } = await client.auth.getUser();
      if (!user) return; // anonimowe ulubione zostają tylko na tym urządzeniu
      const key = button.dataset.key;
      if (!key) return;
      if (favs.has(key)) {
        const { error } = await client.from("user_favorites").upsert(
          { user_id:user.id, product_key:key }, { onConflict:"user_id,product_key", ignoreDuplicates:true }
        );
        if (error) console.warn(error.message);
      } else {
        const { error } = await client.from("user_favorites").delete().eq("product_key", key);
        if (error) console.warn(error.message);
      }
    }, 0);
  });

  window.addEventListener("gl-products-ready", syncFavorites);
  client.auth.onAuthStateChange(() => setTimeout(syncFavorites, 0));
})();
