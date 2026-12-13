import { forwardRef } from 'react'

const Button = forwardRef(function Button(
  { variant = 'primary', className = '', type = 'button', ...props },
  ref,
) {
  const classes = ['button', `button--${variant}`, className]
    .filter(Boolean)
    .join(' ')

  return <button ref={ref} className={classes} type={type} {...props} />
})

export default Button
