import { useId } from 'react'
import Button from './Button.jsx'
import FocusTrap from './FocusTrap.jsx'
import Icon from './Icon.jsx'

function Modal({ title, onClose, children }) {
  const titleId = useId()

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <FocusTrap className="modal-dialog" onEscape={onClose}>
        <section
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
        >
          <div className="modal-heading">
            <h2 id={titleId}>{title}</h2>
            <Button
              variant="icon"
              aria-label="Close dialog"
              title="Close dialog"
              onClick={onClose}
            >
              <Icon name="x" size={18} />
            </Button>
          </div>
          {children}
        </section>
      </FocusTrap>
    </div>
  )
}

export default Modal
