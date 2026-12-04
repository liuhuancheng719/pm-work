import Cocoa
import CoreText

guard CommandLine.arguments.count >= 2 else {
    fputs("Usage: swift generate-icon.swift [ignored-input] <output.png>\n", stderr)
    exit(1)
}
let outPath = CommandLine.arguments.last!

let size = 1024
let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil,
    pixelsWide: size,
    pixelsHigh: size,
    bitsPerSample: 8,
    samplesPerPixel: 4,
    hasAlpha: true,
    isPlanar: false,
    colorSpaceName: .deviceRGB,
    bytesPerRow: 0,
    bitsPerPixel: 0
)!

NSGraphicsContext.saveGraphicsState()
let ctx = NSGraphicsContext(bitmapImageRep: rep)!
ctx.imageInterpolation = .high
NSGraphicsContext.current = ctx
let cgCtx = ctx.cgContext

// macOS Big Sur+ standard squircle inset (824x824 centered in 1024x1024, transparent exterior)
let iconRect = NSRect(x: 100, y: 100, width: 824, height: 824)
let squircle = NSBezierPath(roundedRect: iconRect, xRadius: 185, yRadius: 185)

// Soft Apple-style elevation shadow
NSGraphicsContext.saveGraphicsState()
let shadow = NSShadow()
shadow.shadowColor = NSColor(white: 0.0, alpha: 0.22)
shadow.shadowOffset = NSSize(width: 0, height: -14)
shadow.shadowBlurRadius = 28
shadow.set()
NSColor.white.setFill()
squircle.fill()
NSGraphicsContext.restoreGraphicsState()

// Subtle off-white top-to-bottom gradient background
NSGraphicsContext.saveGraphicsState()
squircle.addClip()
let topWhite = NSColor(calibratedRed: 1.0, green: 1.0, blue: 1.0, alpha: 1.0)
let bottomWhite = NSColor(calibratedRed: 0.949, green: 0.953, blue: 0.969, alpha: 1.0)
if let bgGradient = NSGradient(starting: topWhite, ending: bottomWhite) {
    bgGradient.draw(in: iconRect, angle: -90)
}

// Pure Forest Green (#1B5E20) ultra-bold "PM" scaled cleanly to fill ~80% width, zero miter artifacts
let forestGreen = NSColor(calibratedRed: 27.0 / 255.0, green: 94.0 / 255.0, blue: 32.0 / 255.0, alpha: 1.0)
let font = NSFont.systemFont(ofSize: 480, weight: .black)
let attrs: [NSAttributedString.Key: Any] = [
    .font: font,
    .foregroundColor: forestGreen,
    .kern: -22.0,
]
let attrStr = NSAttributedString(string: "PM", attributes: attrs)
let line = CTLineCreateWithAttributedString(attrStr)
let bounds = CTLineGetImageBounds(line, cgCtx)

let targetWidth = iconRect.width * 0.78
let scaleX = targetWidth / bounds.width
let scaleY = scaleX * 1.12

cgCtx.saveGState()
cgCtx.setShadow(
    offset: CGSize(width: 0, height: -16),
    blur: 16,
    color: CGColor(red: 27.0 / 255.0, green: 94.0 / 255.0, blue: 32.0 / 255.0, alpha: 0.20)
)
cgCtx.translateBy(x: iconRect.midX, y: iconRect.midY)
cgCtx.scaleBy(x: scaleX, y: scaleY)
cgCtx.textPosition = CGPoint(x: -bounds.midX, y: -bounds.midY)
CTLineDraw(line, cgCtx)
cgCtx.restoreGState()

NSGraphicsContext.restoreGraphicsState()

// Crisp subtle border for light-background visibility
NSColor(white: 0.0, alpha: 0.07).setStroke()
squircle.lineWidth = 2.0
squircle.stroke()

NSGraphicsContext.restoreGraphicsState()

guard let png = rep.representation(using: .png, properties: [:]) else {
    fputs("Failed to encode PNG\n", stderr)
    exit(1)
}
try png.write(to: URL(fileURLWithPath: outPath))
