# RayoDL changes

Bot de Discord que consulta la API pública de FLZ 5.0 y publica cambios de RayoDL en un único canal, con un embed independiente por evento.

## Qué detecta esta primera versión
- Récords nuevos que aparecen en `history`.
- Nuevos victors al 100%; si es el primer 100% detectado para ese nivel, el embed se marca como **First Victor**.
- Nuevo hardest (primer nivel de `levels`).
- Cambios de posición (el orden del array `levels` determina la posición).
- Niveles añadidos y eliminados.

No se utiliza `reviewedAt` para decidir si un récord está aprobado. La API ya devuelve `records` e `history` filtrados por `status = approved`.

## Configuración en GitHub

En Settings → Secrets and variables → Actions → New repository secret, crea estos tres secretos:

- `DISCORD_TOKEN`: token del bot de Discord.
- `DISCORD_CHANNEL_ID`: ID del canal donde publicará.
- `SUPABASE_PUBLISHABLE_KEY`: Publishable Key de Supabase (no uses service_role ni sb_secret).

En Settings → Actions → General, asegúrate de permitir que GitHub Actions pueda crear y aprobar cambios si el repositorio lo requiere. El workflow ya solicita `contents: write` para guardar `data/state.json`.

## Primera ejecución
1. Sube todos los archivos del ZIP a la raíz del repositorio.
2. Añade los tres secretos.
3. Ve a Actions → RayoDL weekly changes → Run workflow.
4. La primera ejecución guarda una copia inicial y **no anuncia los récords antiguos**.
5. A partir de la siguiente ejecución, publica los cambios detectados.

## Horario
El workflow se activa los domingos a las 18:00 y 19:00 UTC. El programa comprueba la hora `Europe/Madrid` y solo trabaja a las 20:00 hora peninsular, tanto en invierno como en verano. `workflow_dispatch` permite probar/inicializar manualmente.

## Limitaciones conocidas
- Se comparan instantáneas semanales. Si un cambio ocurre y se revierte entre ejecuciones, no se detectará.
- Los anuncios oficiales y los cambios de verificaciones quedan para una siguiente versión porque hay que confirmar sus campos y reglas.
- El significado de First Victor se interpreta aquí como el primer récord al 100% detectado para un nivel según el historial disponible. Si RayoDL utiliza otra definición, debe ajustarse.
- Si el envío de Discord falla a mitad de una tanda, algún mensaje podría repetirse en la siguiente ejecución.

## Seguridad
Nunca subas tokens ni claves al repositorio. Guárdalos únicamente como GitHub Actions secrets.
