// Mensajería SIMULADA: un broker en memoria, sin RabbitMQ ni Kafka.
// La API publica un evento después de cada cambio y lo entrega a la app de destino.
// Si el destino está desconectado, el mensaje queda en el historial y se entrega al reconectar.
// Limitación: el historial (últimos 100 mensajes) se pierde al reiniciar la API.
import { randomUUID } from 'node:crypto';
import { Router } from 'express';

const MAXIMO = 100;

export function crearBroker() {
  const sesion = randomUUID().slice(0, 8);
  const historial = [];
  const suscriptores = new Set();
  let secuencia = 0;

  // `desde` es el id del último mensaje recibido. Si es de otra sesión, se entrega todo.
  const paraApp = (app, desde) => {
    const [s, n] = String(desde ?? '').split(':');
    const ultimo = s === sesion ? Number(n) : 0;
    return historial.filter((m) => m.destino === app && m.secuencia > ultimo);
  };

  return {
    paraApp,
    publicar({ tipo, origen, destino, mensaje, datos }) {
      secuencia += 1;
      const evento = {
        id: `${sesion}:${secuencia}`,
        secuencia,
        tipo,
        origen,
        destino,
        mensaje,
        datos,
        fecha: new Date().toISOString(),
      };
      historial.push(evento);
      if (historial.length > MAXIMO) historial.shift();
      for (const s of suscriptores) if (s.app === destino) s.entregar(evento);
      return evento;
    },
    // Entrega primero lo pendiente y luego cada mensaje nuevo. Devuelve la función para darse de baja.
    suscribir(app, desde, entregar) {
      paraApp(app, desde).forEach(entregar);
      const suscriptor = { app, entregar };
      suscriptores.add(suscriptor);
      return () => suscriptores.delete(suscriptor);
    },
  };
}

export function rutasEventos(broker) {
  const r = Router();

  // GET /eventos — mensajes dirigidos a la aplicación que pregunta.
  r.get('/', (req, res) => {
    res.json({ datos: broker.paraApp(req.cliente.app, req.query.desde) });
  });

  // GET /eventos/flujo — la misma cola, pero empujada en vivo (Server-Sent Events).
  r.get('/flujo', (req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(': conectado\n\n');
    const baja = broker.suscribir(req.cliente.app, req.query.desde, (e) => {
      res.write(`id: ${e.id}\ndata: ${JSON.stringify(e)}\n\n`);
    });
    const latido = setInterval(() => res.write(': latido\n\n'), 20_000);
    res.on('close', () => {
      clearInterval(latido);
      baja();
    });
  });

  return r;
}
