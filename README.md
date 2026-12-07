# Coca-Cola · Inventario de tienda

Proyecto académico de Investigación de Operaciones, Tema 4 · Teoría de inventarios. Ingeniería en Sistemas Computacionales, ISC-3A. Julián Eduardo Chi Chable.

[Ir al sistema publicado](https://julianchi.github.io/coca-cola-inventario/)

## Operación

- **Resumen** muestra los indicadores, las existencias y los movimientos recientes. Puede cargar ocho presentaciones ficticias para practicar.
- **Productos y Catálogos** administra presentaciones, categorías y proveedores. Archivar se habilita con existencia cero y conserva el historial.
- **Movimientos** registra entradas, salidas y ajustes por conteo. Las búsquedas y filtros facilitan la consulta. Se puede descargar el catálogo activo y el historial reciente en CSV.
- **Reabastecimiento** calcula el punto de reorden y el lote económico, pedidos promedio, intervalo y costo relevante anual.
- **Manual y modelo MER** incluye la guía, las relaciones entre entidades y el [manual ilustrado en PDF](public/Manual_y_MER_CocaCola.pdf).

Cada navegador tiene un inventario de trabajo independiente que persiste en la base de datos. GitHub Pages publica la interfaz y esta se conecta a la API del proyecto, alojada en ChatGPT Sites con Cloudflare D1. Los datos de demostración son ficticios. El cálculo EOQ orienta compras y no altera la existencia.

## Ejecutar en local

Se requiere Node.js 22.13 o posterior. No hay dependencias externas de desarrollo.

```sh
npm run dev
```

Abre `http://localhost:3000`. La ejecución local utiliza SQLite y crea su base en `.data/`. El despliegue utiliza Cloudflare D1 con la misma migración.

```sh
npm test
npm run build
```

## Archivos

| Ruta | Contenido |
| --- | --- |
| `public/` | Interfaz, estilos, cálculos y manual |
| `server/` | API, validaciones y operaciones de inventario |
| `drizzle/0000_inventory.sql` | Esquema SQL y restricciones |
| `scripts/` | Desarrollo local y compilación para Cloudflare Workers |
| `tests/` | Pruebas automatizadas de persistencia, operaciones, EOQ y CSV |

En la base, `inventory_spaces` identifica cada inventario. Las cuatro entidades de operación pertenecen a ese espacio para conservar independientes sus códigos, catálogos y movimientos. El alta inicial y cada movimiento se registran en lotes atómicos. El stock nunca puede quedar negativo.
