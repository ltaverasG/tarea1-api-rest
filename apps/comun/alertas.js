// Centro de mensajes compartido por las dos apps. Escucha GET /eventos/flujo.
// Se usa fetch en vez de EventSource porque EventSource no permite enviar la cabecera X-API-Key.
(() => {
  const { urlApi, apiKey } = window.CONFIG;

  window.iniciarAlertas = ({ alRecibir, interesa = () => true }) => {
    const raiz = document.createElement('div');
    raiz.className = 'mensajeria';
    raiz.innerHTML = `
      <section class="msj-panel" hidden aria-label="Mensajes recibidos">
        <header><strong>Mensajes recibidos</strong><span class="msj-estado">Conectando…</span></header>
        <ol class="msj-lista"></ol>
        <p class="msj-vacio">Todavía no hay mensajes.</p>
        <footer><button type="button" class="msj-pausa">Simular desconexión</button></footer>
      </section>
      <button type="button" class="msj-campana" aria-expanded="false">🔔 Mensajes <span class="msj-globo" hidden>0</span></button>`;
    document.body.append(raiz);
    const $ = (s) => raiz.querySelector(s);

    let ultimo = '';
    let sinLeer = 0;
    let pausado = false;
    let control = null;
    let reintento = null;
    let conectadoEn = 0;
    let yaConecto = false;
    let esReconexion = false;

    const marcar = (texto, clase) => {
      $('.msj-estado').textContent = texto;
      raiz.dataset.conexion = clase;
    };

    const globo = () => {
      $('.msj-globo').hidden = sinLeer === 0;
      $('.msj-globo').textContent = sinLeer;
    };

    function recibir(e) {
      ultimo = e.id;
      if (!interesa(e)) return;
      // Lo publicado antes de conectar estaba esperando en la cola.
      const previo = Date.parse(e.fecha) < conectadoEn;
      const enCola = previo && esReconexion;
      const historico = previo && !esReconexion; // al abrir la app: se lista sin alertar
      const li = document.createElement('li');
      li.className = e.tipo.startsWith('stock.') ? 'urgente' : '';
      for (const [clase, texto] of [
        ['msj-ruta', `${e.origen} → ${e.destino} · ${e.tipo}`],
        ['msj-texto', e.mensaje],
        ['msj-hora', `${new Date(e.fecha).toLocaleTimeString('es-DO')}${enCola ? ' · entregado desde la cola' : ''}`],
      ]) {
        const el = document.createElement('span');
        el.className = clase;
        el.textContent = texto;
        li.append(el);
      }
      $('.msj-lista').prepend(li);
      $('.msj-vacio').hidden = true;
      if (historico) return;
      if ($('.msj-panel').hidden) sinLeer += 1;
      globo();
      alRecibir(e);
    }

    async function conectar() {
      clearTimeout(reintento);
      const propio = new AbortController();
      control = propio;
      try {
        const inicio = Date.now();
        const res = await fetch(`${urlApi}/eventos/flujo?desde=${encodeURIComponent(ultimo)}`, {
          headers: { 'X-API-Key': apiKey },
          signal: propio.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        conectadoEn = inicio;
        esReconexion = yaConecto;
        yaConecto = true;
        marcar('En línea', 'ok');
        const lector = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let pendiente = '';
        for (;;) {
          const { value, done } = await lector.read();
          if (done) break;
          pendiente += value;
          const bloques = pendiente.split('\n\n');
          pendiente = bloques.pop();
          for (const bloque of bloques) {
            const datos = bloque.split('\n').find((l) => l.startsWith('data: '));
            if (datos) recibir(JSON.parse(datos.slice(6)));
          }
        }
      } catch {
        /* se reintenta abajo */
      }
      if (pausado || control !== propio) return;
      marcar('Sin conexión, reintentando…', 'error');
      reintento = setTimeout(conectar, 3000);
    }

    $('.msj-campana').addEventListener('click', () => {
      const panel = $('.msj-panel');
      panel.hidden = !panel.hidden;
      $('.msj-campana').setAttribute('aria-expanded', String(!panel.hidden));
      sinLeer = 0;
      globo();
    });

    // Para la clase: desconecta esta app y demuestra que los mensajes esperan en la cola.
    $('.msj-pausa').addEventListener('click', () => {
      pausado = !pausado;
      $('.msj-pausa').textContent = pausado ? 'Reconectar' : 'Simular desconexión';
      if (pausado) {
        clearTimeout(reintento);
        control.abort();
        marcar('Desconectada: los mensajes quedan en cola', 'error');
      } else {
        conectar();
      }
    });

    conectar();
  };
})();
