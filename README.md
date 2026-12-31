# mynatio – MVP

Pagina statica (GitHub Pages) con due schede:

- **Crea**: selezioni le province sulla mappa e salvi la tua "nazione".
- **Galleria**: mappa aggregata e schede di tutte le nazioni salvate.

I dati restano su Aruba: la pagina chiama due script PHP via `fetch`.

```
index.html, app.js, avatars.js, style.css, config.js, province.geojson  -> GitHub Pages
aruba-api/                                                  -> hosting Aruba
```

## 1. Aruba

1. Carica il contenuto di `aruba-api/` in una cartella del sito, ad esempio `/api/`.
2. Crea `config.php` partendo da `config.sample.php`, con i dati del database.
   In `allowed_origins` metti l'indirizzo GitHub Pages, per esempio `https://tuo-utente.github.io`.
3. Prova nel browser `https://www.mynatio.com/api/get_selezioni.php`: deve restituire un JSON.

La tabella usata è `selezioni_province`, la stessa di prima.

### Colore delle nazioni

Chi crea una nazione può sceglierne il colore. Per salvarlo serve la colonna `color`:
esegui una volta `aruba-api/aggiungi_colore.sql` da phpMyAdmin (scheda SQL).
Finché la colonna non c'è, l'API funziona lo stesso e le nazioni usano il colore automatico.

### Avatar di chi gestisce la nazione

Chi crea una nazione può scegliere fino a 5 avatar (disegnati in `avatars.js`). Per salvarli serve la
colonna `avatars`: esegui una volta `aruba-api/aggiungi_avatar.sql` da phpMyAdmin (scheda SQL).
Finché la colonna non c'è, le nazioni mostrano un avatar neutro.

## 2. GitHub Pages

1. In `config.js` imposta `API_BASE` con l'indirizzo della cartella del punto 1.
2. Carica il repository su GitHub. `config.php` è escluso da `.gitignore`.
3. Vai in Settings → Pages → Deploy from branch → `main` / root.

## Prova in locale

```
python -m http.server 8000
```

Poi apri http://localhost:8000. Le chiamate vanno all'API configurata in `config.js`.
