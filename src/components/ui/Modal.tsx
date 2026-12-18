/* eslint-disable */
// @ts-nocheck
import { motion, useDragControls } from 'motion/react';
import { Backdrop, SPRING_SHEET, SPRING_POP, shouldClose, dragStartOk } from './Motion';
import { Icon } from './Icon';

// ── MODAL ─────────────────────────────────────────────────────────────────────
// tall: en el celular la hoja ocupa siempre el 92% del alto, así no crece ni se achica (y no mueve lo que estás tocando)
// altoFijo: lo mismo también en la compu (Cotizar: la ventana centrada crecía y corría los botones)
// Animación tipo iOS: en el celular la hoja sube desde abajo y se cierra deslizándola hacia abajo desde la barrita
// o el título (además de la X y tocar afuera). En compu aparece al centro con un leve zoom.
// Para que también se anime al salir, quien la usa la envuelve en <AnimatePresence> con una key.
// icon: ícono opcional al lado del título (ej. 'calculator' en Cotizar), en azul
export function Modal({ title, onClose, children, isMobile, tall = false, altoFijo = false, icon = '' }) {
  const drag = useDragControls();
  return (
    <Backdrop
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,.4)',
        WebkitBackdropFilter: 'blur(6px)',
        backdropFilter: 'blur(6px)',
        zIndex: 200,
        display: 'flex',
        alignItems: isMobile ? 'flex-end' : 'center',
        justifyContent: 'center',
        padding: isMobile ? 0 : 12,
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        initial={isMobile ? { y: '100%' } : { opacity: 0, scale: 0.94, y: 14 }}
        animate={isMobile ? { y: 0 } : { opacity: 1, scale: 1, y: 0 }}
        exit={isMobile ? { y: '100%', transition: { duration: 0.24, ease: [0.32, 0.72, 0, 1] } } : { opacity: 0, scale: 0.96, y: 8, transition: { duration: 0.16 } }}
        transition={isMobile ? SPRING_SHEET : SPRING_POP}
        drag={isMobile ? 'y' : false}
        dragListener={false}
        dragControls={drag}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0, bottom: 1 }}
        onDragEnd={(e, info) => shouldClose(info) && onClose()}
        style={{
          background: 'var(--bg)',
          borderRadius: isMobile ? 'var(--r-sheet) var(--r-sheet) 0 0' : 'var(--r-card)',
          width: '100%',
          maxWidth: isMobile ? '100%' : 520,
          maxHeight: '92vh',
          height: altoFijo || (isMobile && tall) ? '92vh' : undefined,
          overflow: 'auto',
          boxShadow: '0 -4px 40px rgba(0,0,0,.16)',
        }}
      >
        {/* Barrita y título: de acá se arrastra la hoja para cerrarla */}
        <div
          onPointerDown={(e) => isMobile && dragStartOk(e) && drag.start(e)}
          style={{ touchAction: isMobile ? 'none' : undefined, cursor: isMobile ? 'grab' : undefined, userSelect: isMobile ? 'none' : undefined, WebkitUserSelect: isMobile ? 'none' : undefined }}
        >
        {isMobile && (
          <div
            style={{
              width: 38,
              height: 5,
              background: 'var(--handle)',
              borderRadius: 3,
              margin: '8px auto 0',
            }}
          />
        )}
        <div
          style={{
            padding: isMobile ? '14px 20px 0' : '20px 24px 0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingBottom: 8,
          }}
        >
          <span
            style={{
              fontWeight: 'var(--w-title)',
              fontSize: 20,
              letterSpacing: '-.01em',
              color: 'var(--ink)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            {icon && <Icon name={icon} size={22} color="var(--acc)" />}
            {title}
          </span>
          <button
            onClick={onClose}
            aria-label="Cerrar"
            style={{
              background: 'var(--fill)',
              border: 'none',
              borderRadius: '50%',
              width: 30,
              height: 30,
              cursor: 'pointer',
              fontSize: 18,
              color: 'var(--mut)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontFamily: 'inherit',
            }}
          >
            <Icon name="close" size={17} strokeWidth={2.5} />
          </button>
        </div>
        </div>
        <div
          style={{ padding: isMobile ? '12px 16px 32px' : '14px 20px 28px' }}
        >
          {children}
        </div>
      </motion.div>
    </Backdrop>
  );
}
