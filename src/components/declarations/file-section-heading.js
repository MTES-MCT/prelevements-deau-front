export const fileSectionClassName = 'fr-mb-4w border border-gray-200 bg-white p-5 md:p-6'

export default function FileSectionHeading({title, children}) {
  return (
    <div>
      <h2 className='fr-h4 fr-mb-1v'>{title}</h2>
      {children && <p className='fr-text--sm fr-mb-0 text-gray-600'>{children}</p>}
    </div>
  )
}
