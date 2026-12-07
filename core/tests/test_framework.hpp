#ifndef nav_test_framework_hpp
#define nav_test_framework_hpp

#include <stdio.h>
#include <stdlib.h>

inline unsigned int test_assertion_count = 0u;

#define test_expect(condition)                                                                                         \
    do                                                                                                                 \
    {                                                                                                                  \
        ++test_assertion_count;                                                                                        \
        if (!(condition))                                                                                              \
        {                                                                                                              \
            fprintf(stderr, "assertion failed at %s:%d: %s\n", __FILE__, __LINE__, #condition);                        \
            exit(EXIT_FAILURE);                                                                                        \
        }                                                                                                              \
    } while (0)

#define test_run(test_fn)                                                                                              \
    do                                                                                                                 \
    {                                                                                                                  \
        printf("[run ] %s\n", #test_fn);                                                                               \
        test_fn();                                                                                                     \
        printf("[pass] %s\n", #test_fn);                                                                               \
    } while (0)

#endif
