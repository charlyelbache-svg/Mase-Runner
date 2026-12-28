# Maze Runner — Nivel 01

Primera prueba 3D para GitHub Pages con Three.js y los dos FBX recibidos de Mixamo.

## Qué contiene

- Laberinto circular amplio, generado al iniciar cada partida.
- Muros altos de piedra clara y suelo verde/tierra con contraste de día.
- Plaza despejada en el centro como punto de salida.
- Cámara en tercera persona que sigue al jugador.
- Movimiento con joystick táctil o WASD/flechas.
- Cámara controlada arrastrando el lado derecho de la pantalla.
- Colisión contra las paredes.
- Minimapa que sigue al jugador.
- Modelo corporal y animación de carrera desde `Running.fbx`.
- Animación de reposo desde `Idle.fbx`.
- Tres figuras de prueba en la plaza: el cuerpo de `Running.fbx`, el segundo cuerpo incluido en `Idle.fbx` y una copia temporal mientras llega un tercer FBX corporal distinto.

## Archivos FBX

Deja los dos archivos exactamente aquí:

```text
assets/Running.fbx
assets/Idle.fbx
```

Los dos FBX subidos contienen geometría, piel, huesos y clips de animación. `Running.fbx` se usa como jugador y fuente de la carrera; `Idle.fbx` aporta la animación de reposo y también se muestra como segundo cuerpo de prueba. La tercera figura es una copia temporal del jugador porque no se recibió un tercer FBX corporal distinto.

## Publicar en GitHub Pages

1. Crea un repositorio nuevo, por ejemplo `maze-runner`.
2. Sube **todo el contenido** de esta carpeta a la raíz del repositorio: `index.html`, `styles.css`, `src/`, `assets/` y `README.md`.
3. En GitHub abre **Settings → Pages**.
4. En **Build and deployment**, selecciona **Deploy from a branch**.
5. Selecciona la rama `main` y la carpeta `/ (root)`, y guarda.
6. Abre la dirección que GitHub Pages muestre.

No necesita npm, Vite ni compilación: es un proyecto web estático. El navegador descarga Three.js desde jsDelivr, por lo que necesita conexión a Internet al abrir el juego.

## Controles

- Móvil: joystick inferior izquierdo para caminar; arrastra el lado derecho para girar la cámara.
- PC: WASD o flechas para moverte; mantén y arrastra el ratón en la parte derecha para mirar.
- Botón `⟳`: devuelve la cámara a su orientación inicial.

## Nota de esta primera versión

Es una base jugable para probar escala, sensación de pasillos, paredes y animaciones. El personaje 02 utiliza la malla que viene dentro de `Idle.fbx`; el personaje 03 es una copia temporal del jugador. Cuando se incorpore el tercer FBX corporal distinto, podremos sustituir esa copia sin rehacer cámara, colisiones ni controles.
