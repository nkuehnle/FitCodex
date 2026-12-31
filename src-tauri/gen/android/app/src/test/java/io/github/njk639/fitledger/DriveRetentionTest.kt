package io.github.njk639.fitledger

import org.junit.Assert.assertEquals
import org.junit.Test

class DriveRetentionTest {
    private val prefix = "fitcodex-auto-"
    private fun name(day: Int) = "%s2026-12-%02d.fitcodex".format(prefix, day)

    @Test
    fun keepsOnlyTheNewestN() {
        val files = (1..10).map { "id$it" to name(it) }.shuffled()
        val gone = staleBackups(files, "id10", name(10), prefix, 4)
        assertEquals((1..6).map { "id$it" }.toSet(), gone.toSet())
    }

    @Test
    fun aSecondUploadTheSameDayReplacesTheFirst() {
        val files = listOf("a" to name(1), "b" to name(2), "old" to name(3), "new" to name(3))
        assertEquals(listOf("old"), staleBackups(files, "new", name(3), prefix, 4))
    }

    @Test
    fun deletesNothingBelowTheLimitAndNeverOtherFiles() {
        val files = listOf("a" to name(1), "new" to name(2), "mine" to "notes.txt")
        assertEquals(emptyList<String>(), staleBackups(files, "new", name(2), prefix, 4))
        assertEquals(listOf("a"), staleBackups(files, "new", name(2), prefix, 1))
    }

    @Test
    fun repeatedDailyUploadsNeverExceedTheLimit() {
        var drive = listOf<Pair<String, String>>()
        for (day in 1..28) {
            drive = drive + ("id$day" to name(day))
            val gone = staleBackups(drive, "id$day", name(day), prefix, 7).toSet()
            drive = drive.filter { it.first !in gone }
            assertEquals(minOf(day, 7), drive.size)
        }
        assertEquals((22..28).map { "id$it" }, drive.map { it.first })
    }
}
