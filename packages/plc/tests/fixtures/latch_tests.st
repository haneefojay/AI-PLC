SETUP
VAR
    l : Latch;
END_VAR
END_SETUP

TEST 'set latches'
    l(set_in := TRUE, reset_in := FALSE);
    l(set_in := FALSE, reset_in := FALSE);
    ASSERT_TRUE(l.q);
END_TEST

TEST 'reset wins'
    l(set_in := TRUE, reset_in := TRUE);
    ASSERT_FALSE(l.q);
END_TEST

TEST 'deliberately failing'
    l(set_in := FALSE, reset_in := FALSE);
    ASSERT_TRUE(l.q);
END_TEST
