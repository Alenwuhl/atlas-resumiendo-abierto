# Atlas de anatomía 3D

Modelo 3D del cuerpo humano, de hombre y de mujer, con su visor, adaptado por
Resumiendo a partir de Z-Anatomy.

## Usarlo

Hace falta Node 22 o posterior.

```bash
npm install
```

```bash
npm run dev
```

## Qué hay

| Carpeta | Contenido |
|---|---|
| `public/modelo/` | El modelo adaptado: un archivo por sistema, las inserciones, lo propio de la mujer y el índice (`manifest`) |
| `app/utils/anatomia/` | Motor 3D, formato de los archivos, cortes y colores |
| `app/components/anatomia/` | Pantalla del atlas |
| `app/composables/` | Estado de la vista |

Los `.bin` están comprimidos sin pérdida con un formato propio, y los pocos que ocupan menos
así, con gzip. `binary.ts` y `mesh.ts` explican cómo se leen y `encode.ts`, cómo se escriben.

## Qué no hay

Los textos de las fichas de cada músculo, las prácticas y sus datos, las marcas de Resumiendo
(nombre dibujado, logo, letras y stickers) y todo lo demás de su sitio. Sin las fichas, los
colores por nervio quedan vacíos.

## Créditos

- **Z-Anatomy**, de Gauthier Kervyn y colaboradores. CC BY-SA 4.0. https://www.z-anatomy.com/
- **BodyParts3D**, © The Database Center for Life Science. CC BY 4.0.
  https://dbarchive.biosciencedbc.jp/en/bodyparts3d/desc.html
- Valvas anteriores mitral y tricúspide, coroides, tarsos y mesenterio:
  **BodyParts3D 4.3**, © The Database Center for Life Science, CC BY-SA 2.1 Japón, adaptadas
  (escala, posición y simplificación). https://github.com/olivercase/body_parts_3d_api y
  https://creativecommons.org/licenses/by-sa/2.1/jp/
- Modelos de referencia que nombra Z-Anatomy:
  - Brainder y White matter, University of Washington.
  - Cranial Nerves and Foramina, University of Dundee, CAHID. CC BY 4.0.
  - Anatomy of the Inner Ear, University of Dundee School of Medicine. CC BY-NC-SA 4.0.
  - Kidney, Lissie Cowley. CC BY-NC 4.0.
- Órganos, piel y proporciones de mujer: **3D Reference Organ Set for Female v1.5**, K. Browne y
  H. Schlehlein, HuBMAP / Human Reference Atlas. CC BY 4.0.
  https://doi.org/10.48539/HBM352.BTSQ.586

Cambios: selección de estructuras y nombres en español, orden por sistema y región, superficies
comprimidas, otros colores, cuerpo de mujer con las proporciones del modelo de referencia y con
el ancho de la pelvis ajustado. Los autores originales no revisaron ni avalan esta adaptación.

## Antes de reutilizarlo

Z-Anatomy distribuye el conjunto con licencia CC BY-SA 4.0. Entre sus modelos de referencia
nombra dos que no permiten uso comercial: *Anatomy of the Inner Ear* (CC BY-NC-SA 4.0) y
*Kidney* (CC BY-NC 4.0). No pudimos confirmar si alguna pieza de este atlas deriva de ellos.

Las que podrían derivar son:

- **Oído:** cóclea, vestíbulo, martillo, yunque, estribo y membrana timpánica.
- **Riñón:** riñón, pelvis renal, y arterias y venas intrarrenales.

Si vas a usar esas piezas con fines comerciales, verificá antes su origen con Z-Anatomy.

## Licencia

[CC BY-SA 4.0](LICENSE), el modelo y el código, con la salvedad de arriba. Si lo usás o lo
cambiás, nombrá a los autores y compartilo con la misma licencia.
