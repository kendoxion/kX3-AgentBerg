package com.kendoxion.kx3ag.data.attachments

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

class DocumentTextExtractorTest {
    @Test
    fun `extracts paragraphs and unescapes entities from DOCX archive`() {
        val baos = ByteArrayOutputStream()
        ZipOutputStream(baos).use { zip ->
            zip.putNextEntry(ZipEntry("word/document.xml"))
            val xml = """
                <?xml version="1.0" encoding="UTF-8"?>
                <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
                  <w:body>
                    <w:p><w:r><w:t>Hello Kx3AG &amp; Friends</w:t></w:r></w:p>
                    <w:p><w:r><w:t>Line 2 &lt;verified&gt;</w:t></w:r></w:p>
                  </w:body>
                </w:document>
            """.trimIndent()
            zip.write(xml.toByteArray(Charsets.UTF_8))
            zip.closeEntry()
        }

        val extracted = DocumentTextExtractor.extractDocx(baos.toByteArray())
        assertEquals("Hello Kx3AG & Friends\nLine 2 <verified>", extracted)
    }

    @Test
    fun `extracts literal text operators from PDF body`() {
        val pdf = "%PDF-1.4\n1 0 obj\n<< /Length 44 >>\nstream\nBT /F1 12 Tf (Kx3AG PDF Extract OK) Tj ET\nendstream\nendobj\n%%EOF"
        val extracted = DocumentTextExtractor.extractPdf(pdf.toByteArray(Charsets.ISO_8859_1))
        assertTrue(extracted?.contains("Kx3AG PDF Extract OK") == true)
    }
}
